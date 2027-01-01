// PART B (decision + action): F11, one case file → one Plan.
// Code settles the clear steps and picks every account and amount; the AI (judge.js) only judges the story.
import { config } from '../../config.js';
import { applyCorrectionGuidance, findSimilarCorrections, patternOf } from './corrections.js';
import { observe } from './shadow.js';
import { LIMITS, runJudge } from './judge.js';
import { getRuleSheet } from './ruleSheet.js';
import { renderTemplate } from './templates.js';
import { Plan, RENEW_BEFORE_MINUTES, keys, ANSWER_WAIT, LATER_WAIT, otherTheftsAt } from './types.js';

const LIVE = ['REQUESTED', 'STARTING', 'ACTIVE', 'UNDER_REVIEW'];
const MAX_RETRIES = 2;
const WATCH_MINUTES = 15;
const STRONG_VERDICT = 0.6; // below this a THEFT or NOT_THEFT counts as UNSURE
const ASK_FOR = { STATEMENT: 'HOW_IT_HAPPENED', POLICE_REPORT: 'POLICE_REPORT', FILE: 'PAYMENT_PROOF' };

const BANK_NAMES = { BCB: 'Byte City Bank', DOEL: 'Doel Wallet', NEON: 'Neon Bank', OHB: 'Old Harbour Bank', SKY: 'Skyline Bank' };
const bankName = (id) => BANK_NAMES[id] ?? id;
const PREFIX = { 'BC-': 'BCB', 'DW-': 'DOEL', 'NB-': 'NEON', 'OH-': 'OHB', 'SK-': 'SKY' }; // as in migration 001
const taka = (n) => `${n.toLocaleString('en-US')} taka`;
const uniq = (list) => [...new Set(list)];
const sum = (list) => list.reduce((total, x) => total + x.amount, 0);

// ---------- Reading the case file ----------

const statusOf = (a) => a.status.toLowerCase();
const isPending = (a) => ['pending', 'sent', 'unknown'].includes(statusOf(a));
const isRejected = (a) => ['rejected', 'refused', 'failed'].includes(statusOf(a));
const ofType = (file, type) => file.actions.filter((a) => a.type === type);

// The next unused <n> of `freeze:<account>:<n>` and friends (stored keys may carry the case id in front).
function nextNumber(file, prefix) {
  const used = file.actions
    .map((a) => a.key.indexOf(prefix) >= 0 && Number(a.key.slice(a.key.indexOf(prefix) + prefix.length)))
    .filter(Number.isInteger);
  return Math.max(0, ...used) + 1;
}


// City time is UTC+6 and night channels go by the city's clock.
function cityMinutes(iso) {
  const d = new Date(Date.parse(iso) + 6 * 3600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

function inWindow(channel, now) {
  const at = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const [from, to, t] = [at(channel.from), at(channel.to), cityMinutes(now)];
  return from <= to ? t >= from && t <= to : t >= from || t <= to;
}

// The ids that prove one kind of evidence for an account. Empty = we don't have it.
function proof(file, kind, holder) {
  const mine = (e) => e.accountId === null || e.accountId === holder.accountId;
  const ids = (test) => file.evidence.filter((e) => test(e) && mine(e)).map((e) => e.id);
  if (kind === 'TRACE') {
    if (holder.traceRefs.length) return holder.traceRefs;
    return file.evidence.filter((e) => e.kind === 'TRACE' && e.accountId === holder.accountId).map((e) => e.id);
  }
  if (kind === 'ACCOUNT_CHECK') return holder.checked ? [holder.accountId] : ids((e) => e.kind === 'ACCOUNT_CHECK' && e.accountId);
  if (kind === 'FILE') return ids((e) => e.kind === 'FILE' || e.kind === 'POLICE_REPORT');
  return ids((e) => e.kind === kind);
}

function proofOf(file, kinds, holder) {
  const ids = [];
  const missing = [];
  for (const kind of kinds) {
    const found = proof(file, kind, holder);
    if (found.length) ids.push(...found);
    else missing.push(kind);
  }
  return { ids: uniq(ids), missing };
}

const allProof = (file, holder) => proofOf(file, ['TRACE', 'ACCOUNT_CHECK', 'STATEMENT', 'POLICE_REPORT', 'APPROVAL', 'FILE'], holder).ids;

// ---------- Questions to the caller ----------

const askerOf = (file) =>
  file.callers.find((c) => file.victim.accountId && c.accounts.includes(file.victim.accountId)) ?? file.callers[0];

const waitedFor = (file, { since }, minutes) => Date.parse(file.now) - Date.parse(since) >= minutes * 60_000;

// A police report takes long and there is no other way to get one, so for that we wait until the run ends.
function mayStillCome(file, asked) {
  if (asked.status === 'LATER') return asked.info === 'POLICE_REPORT' || !waitedFor(file, asked, LATER_WAIT);
  return asked.status === 'WAITING' && !waitedFor(file, asked, ANSWER_WAIT);
}

// 'new': ask it. 'waiting': an answer may still come. 'over': nothing more will come.
function askState(file, info) {
  const asked = file.asked.filter((a) => a.info === info);
  const actions = ofType(file, 'ASK_CALLER').filter((a) => a.request.info === info);
  if (asked.some((a) => mayStillCome(file, a)) || (!asked.length && actions.some(isPending))) return 'waiting';
  return asked.length || actions.length ? 'over' : 'new';
}

// Nothing is lost by waiting for the caller's side before a final no.
const storyIsComing = (file) => askState(file, 'HOW_IT_HAPPENED') === 'waiting';

function ask(file, plan, info) {
  const state = askState(file, info);
  const messageId = askerOf(file)?.messageId;
  if (state === 'waiting') plan.waiting = true;
  if (state !== 'new' || !messageId) return;
  const key = keys.ask(info, messageId);
  if (!plan.actions.some((a) => a.key === key)) {
    plan.actions.push({ key, action: { type: 'ASK_CALLER', info, message_id: messageId } });
  }
}

function watch(file, plan, accountId) {
  if (holderOf(file, accountId).connected === false) return; // that bank can't tell us
  if (ofType(file, 'WATCH_ACCOUNT').some((a) => a.request.account_id === accountId)) return;
  plan.actions.push({ key: keys.watch(accountId, 1), action: { type: 'WATCH_ACCOUNT', account_id: accountId, minutes: WATCH_MINUTES } });
}

// ---------- The Plan ----------

const draft = () => ({
  held: [], actions: [], waiting: false, documentId: null, evidenceIds: [], notes: [],
  confidence: 1, factorsFor: [], factorsAgainst: [], unsureAbout: [],
  doubts: [], // from officer corrections: for the decision, never for the caller's closing message
});

function cite(plan, documentId, ids) {
  plan.documentId ??= documentId;
  plan.evidenceIds.push(...ids);
}

function finish(plan, action, reason, close = null) {
  return Plan.parse({
    decision: {
      action, reason, confidence: plan.confidence, documentId: plan.documentId,
      evidenceIds: uniq(plan.evidenceIds.length ? plan.evidenceIds : close?.evidence ?? []),
      factorsFor: plan.factorsFor, factorsAgainst: plan.factorsAgainst,
      unsureAbout: uniq([...plan.unsureAbout, ...plan.notes, ...plan.doubts]),
    },
    actions: close ? [] : plan.actions,
    close,
    ...(plan.corrections && { corrections: plan.corrections }),
    ...(plan.urgent && { urgent: true }),
  });
}

// Stolen money that went to a shop and that we did not freeze: an honest merchant's money is not ours to hold.
function atShops(file, frozen = []) {
  return file.holders
    .filter((h) => h.risk.shop === 'yes' && !frozen.some((f) => f.accountId === h.accountId))
    .map((h) => ({
      accountId: h.accountId, bank: bankName(h.bankId),
      amount: sum(file.stolenTransfers.filter((t) => t.to === h.accountId)),
    }))
    .filter((s) => s.amount > 0);
}

// `frozen`: the freezes to report, or for a release outcome the amount held or released.
function closeWith(file, plan, outcome, reason, frozen = []) {
  const language = askerOf(file)?.reading.language ?? 'en';
  const evidence = uniq([
    ...plan.evidenceIds,
    ...file.holders.flatMap((h) => h.traceRefs),
    ...file.evidence.filter((e) => e.kind === 'STATEMENT' || e.kind === 'POLICE_REPORT').map((e) => e.id),
  ]);
  const freezes = Array.isArray(frozen)
    ? frozen.map((f) => ({
        accountId: f.accountId, bank: bankName(holderOf(file, f.accountId).bankId), amount: f.amount, documentId: f.basis,
      }))
    : [];
  const shops = ['LOST', 'PARTIAL', 'REJECTED'].includes(outcome) ? atShops(file, freezes) : [];
  // A doubt on the decision is what puts the case under "Needs attention" in the portal.
  if (shops.length) plan.notes.push('The money is with a shop: an officer must review it.');
  const texts = renderTemplate(outcome, language, {
    // One message goes to everybody in the case.
    ownerOnly: file.callers.some((c) => !c.ownsAccount && (file.victim.accountId || c.reading.aboutSomeoneElse)),
    caseRef: file.cityCaseId ?? file.caseId,
    amountFrozen: Array.isArray(frozen) ? Math.min(sum(frozen), file.stolenTotal) : frozen,
    stolenTotal: file.stolenTotal,
    banks: uniq(freezes.map((f) => f.bank).filter(Boolean)),
    accountsFrozen: uniq(freezes.map((f) => f.accountId)).length,
    freezes,
    shops,
    unsure: uniq([...plan.unsureAbout, ...plan.notes]),
    reason,
  });
  return finish(plan, 'CLOSE', reason, {
    outcome, messageToCaller: texts.messageToCaller, reportToBank: texts.reportToBank, evidence,
  });
}

// Turns what was collected into a Plan when the case stays open.
function openPlan(plan, idleReason) {
  const types = plan.actions.map((a) => a.action.type);
  const has = (type) => types.includes(type);
  const total = (type) => sum(plan.actions.filter((a) => a.action.type === type).map((a) => a.action));
  if (has('REQUEST_FREEZE')) return finish(plan, 'FREEZE', `Freeze ${taka(total('REQUEST_FREEZE'))} of traced money while it is still there.`);
  if (has('CONFIRM_FREEZE')) return finish(plan, 'CONFIRM', 'Make the freeze permanent with the proof we now have.');
  if (has('RELEASE_FREEZE')) return finish(plan, 'RELEASE', 'The owner showed that the frozen money is their own.');
  if (has('ESCALATE')) return finish(plan, 'ESCALATE', `${taka(total('ESCALATE'))} is above the limit and needs approval first.`);
  if (has('ASK_CALLER')) return finish(plan, 'ASK', 'We need more from the caller before we can act.');
  return finish(plan, 'WAIT', idleReason);
}

// The freezes that hold money, counted honestly at the end: a temporary one does not survive the run.
// Neither does one under review, unless its confirmation is on its way.
const heldFreezes = (file, atRunEnd) =>
  file.freezes.filter((f) => {
    if (!LIVE.includes(f.status) || f.status === 'REQUESTED') return false;
    const confirming = ofType(file, 'CONFIRM_FREEZE').some((a) => isPending(a) && a.request.freeze_id === f.freezeId);
    return !atRunEnd || confirming || (f.kind !== 'TEMPORARY' && f.status !== 'UNDER_REVIEW');
  });

const outcomeFor = (saved, stolen) => (saved <= 0 ? 'LOST' : saved >= stolen ? 'RECOVERED' : 'PARTIAL');

function closeTheft(file, plan, frozen, why) {
  const saved = Math.min(sum(frozen), file.stolenTotal);
  const outcome = outcomeFor(saved, file.stolenTotal);
  const reason = why ?? {
    RECOVERED: 'All the stolen money is frozen.',
    PARTIAL: `Only ${taka(saved)} of ${taka(file.stolenTotal)} could be frozen.`,
    LOST: atShops(file, frozen).length
      ? 'The money was paid to a shop. We do not freeze a merchant\'s account on our own, so an officer must review it.'
      : 'None of the stolen money can still be saved.',
  }[outcome];
  return closeWith(file, plan, outcome, reason, frozen);
}

function closeAtRunEnd(file, plan) {
  const why = 'The run is ending, so the case closes with what we have.';
  if (file.kind === 'RELEASE_REQUEST') {
    const released = file.freezes.some((f) => f.freezeId === file.releaseTarget?.freezeId && f.status === 'RELEASED');
    return closeWith(file, plan, released ? 'RELEASED' : 'RELEASE_REFUSED', why, file.releaseTarget?.amount ?? 0);
  }
  if (file.kind !== 'THEFT') return closeWith(file, plan, 'REJECTED', why);
  // A theft report still open here was never judged "not a theft" (that closes earlier as REJECTED).
  // If the money couldn't be traced in time, the honest outcome is LOST, not a refusal of the report.
  if (file.stolenTotal === 0) {
    plan.unsureAbout = [...new Set([...(plan.unsureAbout ?? []), 'The money could not be traced before the run ended.'])];
    return closeWith(file, plan, 'LOST', 'The run is ending and the money could not be traced in time, so nothing could be frozen.');
  }
  return closeTheft(file, plan, heldFreezes(file, true), why);
}

// ---------- Rule sheet choices ----------

const bandFits = (entry, total) =>
  (entry.appliesAbove === null || total > entry.appliesAbove) && (entry.appliesUpTo === null || total <= entry.appliesUpTo);

const isTemporary = (entry) => entry.kind === 'TEMPORARY';

// Best first: proof complete, then permanent, then least missing.
function rank(options) {
  return options.sort(
    (a, b) =>
      Number(a.missing.length > 0) - Number(b.missing.length > 0) ||
      (a.missing.length ? a.missing.length - b.missing.length : Number(isTemporary(a.entry)) - Number(isTemporary(b.entry))),
  );
}

function confirmEntry(file, sheet, freeze, holder) {
  const entries = sheet.confirm
    .filter((e) => e.maxTotal === null || freeze.amount <= e.maxTotal)
    .sort((a, b) => (a.maxTotal ?? Infinity) - (b.maxTotal ?? Infinity));
  // After a rule change the old confirm rule may be gone: the current freeze rule is then the basis.
  const list = entries.length || freeze.status !== 'UNDER_REVIEW'
    ? entries
    : sheet.freeze.filter((e) => bandFits(e, freeze.amount) && !isTemporary(e));
  // Banks refused a confirmation that held only the proof its rule names, so everything we have goes along.
  const everything = allProof(file, holder);
  const before = ofType(file, 'CONFIRM_FREEZE').filter((a) => a.request.freeze_id === freeze.freezeId);
  return rank(list.map((entry) => {
    const { ids, missing } = proofOf(file, entry.evidence, holder);
    return { entry, missing, ids: uniq([...ids, ...everything]) };
  }))
    // Never the same request again, but with new proof it may be tried again.
    .filter((o) => !before.some((a) => a.request.basis === o.entry.documentId && o.ids.every((id) => a.request.evidence.includes(id))))
    .map((o) => {
      const tries = before.filter((a) => a.request.basis === o.entry.documentId).length;
      return { ...o, key: keys.confirm(freeze.freezeId, o.entry.documentId) + (tries ? `:${tries + 1}` : '') };
    });
}

const holderOf = (file, accountId) =>
  file.holders.find((h) => h.accountId === accountId) ??
  { accountId, bankId: PREFIX[accountId.slice(0, 3)] ?? null, traceRefs: [], checked: false, stillHere: 0, risk: {} };

// A freeze that is temporary (or under review) and can be made permanent, or else needs proof or renewal.
function confirmStep(file, plan, sheets, freeze) {
  const holder = holderOf(file, freeze.accountId);
  const sheet = sheets[holder.bankId];
  if (!sheet || !freeze.freezeId) return;
  const busy = ofType(file, 'CONFIRM_FREEZE').some((a) => isPending(a) && a.request.freeze_id === freeze.freezeId);
  if (busy) {
    plan.waiting = true;
    return;
  }
  const options = confirmEntry(file, sheet, freeze, holder);
  const ready = options.find((o) => !o.missing.length);
  if (ready) {
    cite(plan, ready.entry.documentId, ready.ids);
    plan.actions.push({
      key: ready.key,
      action: { type: 'CONFIRM_FREEZE', freeze_id: freeze.freezeId, basis: ready.entry.documentId, evidence: ready.ids },
    });
    return;
  }
  for (const kind of options[0]?.missing ?? []) if (ASK_FOR[kind]) ask(file, plan, ASK_FOR[kind]);
  if (isTemporary(freeze) && freeze.expiresAt && Date.parse(freeze.expiresAt) - Date.parse(file.now) <= RENEW_BEFORE_MINUTES * 60_000) {
    const renew = sheet.freeze.find(
      (e) => isTemporary(e) && !e.oneRequestPerAccount && bandFits(e, freeze.amount) && !proofOf(file, e.evidence, holder).missing.length,
    );
    const pending = ofType(file, 'REQUEST_FREEZE').some((a) => isPending(a) && a.request.account_id === freeze.accountId);
    if (renew && !pending) addFreeze(file, plan, holder, renew, proofOf(file, renew.evidence, holder).ids, freeze.amount);
  }
}

// One request, or several of at most maxPerRequest.
function addFreeze(file, plan, holder, entry, ids, amount, { channel } = {}) {
  const per = entry.maxPerRequest ?? amount;
  let n = nextNumber(file, `freeze:${holder.accountId}:`);
  let left = amount;
  const wanted = channel !== undefined ? channel : entry.channel && inWindow(entry.channel, file.now) ? entry.channel.value : null;
  while (left > 0) {
    const part = Math.min(left, per);
    const action = {
      type: 'REQUEST_FREEZE', account_id: holder.accountId, amount: part, basis: entry.documentId, evidence: ids,
      ...(wanted && { channel: wanted }),
    };
    plan.actions.push({ key: keys.freeze(holder.accountId, n++), action });
    left -= part;
    if (entry.oneRequestPerAccount) break;
  }
  if (left > 0) plan.notes.push(`${taka(left)} stays unfrozen: the bank takes one request for ${holder.accountId}.`);
  cite(plan, entry.documentId, ids);
}

// ---------- One account with stolen money ----------

const sameRequest = (a, b) =>
  a.amount === b.amount && a.basis === b.basis && (a.channel ?? null) === (b.channel ?? null) &&
  [...(a.evidence ?? [])].sort().join() === [...(b.evidence ?? [])].sort().join();

/** Why an account can't take a new request now, or null. */
function blockOf(file, accountId) {
  const mine = file.actions.filter((a) => a.request.account_id === accountId);
  const freezes = mine.filter((a) => a.type === 'REQUEST_FREEZE');
  const escalations = mine.filter((a) => a.type === 'ESCALATE');
  if ([...freezes, ...escalations].some(isPending)) return 'pending';
  if (freezes.some((a) => a.reason === 'DUPLICATE_REQUEST')) return 'The bank takes only one request for this account and already had ours.';
  if (escalations.some(isRejected)) return 'Approval was refused.';
  if (file.freezes.some((f) => f.accountId === accountId && f.status === 'RELEASED')) return 'The bank lifted our freeze, so we do not ask again.';
  if (freezes.filter(isRejected).length > MAX_RETRIES) return 'The bank refused this freeze too often.';
  return null;
}

/** Adds the next step for one holder: freeze, escalate or ask. `undoableOnly`: only a temporary freeze. */
function holderStep(file, plan, sheet, { holder, amount, committed }, undoableOnly) {
  const account = holder.accountId;
  const rejected = ofType(file, 'REQUEST_FREEZE').filter((a) => a.request.account_id === account && isRejected(a));
  const last = rejected.at(-1);
  const reasons = rejected.map((a) => a.reason);
  const invalid = rejected.filter((a) => a.reason === 'BASIS_INVALID').map((a) => a.request.basis);
  const total = committed + amount;
  // What already sits under one document at this bank, across all its accounts.
  const under = (documentId) =>
    sum([...plan.held, ...plan.actions.map((a) => a.action).filter((a) => a.type === 'REQUEST_FREEZE')
      .map((a) => ({ accountId: a.account_id, amount: a.amount, basis: a.basis }))]
      .filter((x) => x.basis === documentId && holderOf(file, x.accountId).bankId === holder.bankId));
  const room = (e) => e.maxTotal - under(e.documentId);

  let entries = sheet.freeze.filter((e) => bandFits(e, total) && !invalid.includes(e.documentId));
  const uncapped = entries.filter((e) => e.maxTotal === null || amount <= room(e));
  let want = amount;
  if (uncapped.length) entries = uncapped;
  else if (entries.length) {
    entries = [entries.sort((a, b) => room(b) - room(a))[0]];
    want = Math.min(amount, room(entries[0]));
    if (want <= 0) entries = [];
    else plan.notes.push(`The bank's rule caps the freeze on ${account} at ${taka(entries[0].maxTotal)}.`);
  }
  if (!entries.length) {
    plan.notes.push(`No bank rule allows a freeze of ${taka(total)} on ${account}.`);
    return;
  }

  const extra = reasons.includes('POLICE_REPORT_REQUIRED') ? ['POLICE_REPORT'] : [];
  const options = rank(entries.map((entry) => ({ entry, ...proofOf(file, uniq([...entry.evidence, ...extra]), holder) })));
  // Ask for everything the best rule still needs, all at once.
  const target = options.find((o) => !isTemporary(o.entry)) ?? options[0];
  const fallback = target.missing.length ? options.find((o) => isTemporary(o.entry)) : undefined;
  for (const kind of uniq([...(fallback?.missing ?? []), ...target.missing])) {
    if (ASK_FOR[kind]) ask(file, plan, ASK_FOR[kind]);
    else plan.notes.push(`Still missing ${kind} for ${account}.`);
  }
  const chosen = options.find((o) => !o.missing.length && (!undoableOnly || isTemporary(o.entry)));
  if (!chosen) return;

  const { entry } = chosen;
  let ids = chosen.ids;
  const escalate = (sum_) => {
    plan.actions.push({
      key: keys.escalate(account, nextNumber(file, `escalate:${account}:`)),
      action: { type: 'ESCALATE', account_id: account, amount: sum_, evidence: ids },
    });
    cite(plan, entry.documentId, ids);
  };
  if (entry.approvalAbove !== null && total > entry.approvalAbove) {
    const approval = proof(file, 'APPROVAL', holder);
    if (!approval.length) {
      // An approval that was granted but has not reached the file yet: wait for it.
      if (ofType(file, 'ESCALATE').some((a) => a.request.account_id === account)) plan.waiting = true;
      else escalate(total);
      return;
    }
    ids = uniq([...ids, ...approval]);
  }

  let cap = want;
  let channel;
  if (last?.reason === 'EVIDENCE_MISSING') ids = uniq([...ids, ...allProof(file, holder)]);
  if (last?.reason === 'WRONG_CHANNEL') {
    channel = last.request.channel ? null : sheet.freeze.find((e) => e.channel)?.channel.value ?? 'NIGHT';
  }
  if (last?.reason === 'OVER_LIMIT' && (entry.maxPerRequest === null || last.request.amount <= entry.maxPerRequest)) {
    if (!ofType(file, 'ESCALATE').some((a) => a.request.account_id === account)) return escalate(total);
    if (!proof(file, 'APPROVAL', holder).length) { // granted, but not in the file yet
      plan.waiting = true;
      return;
    }
  }
  if (reasons.includes('OVER_LIMIT')) ids = uniq([...ids, ...proof(file, 'APPROVAL', holder)]);
  if (last?.reason === 'INSUFFICIENT_BALANCE' && last.request.amount <= cap) {
    // Part A traces the account again; until the balance it holds is lower, the same request would fail again.
    if (holder.stillHere >= last.request.amount) {
      plan.notes.push(`${account} holds less than we thought; waiting for a new trace.`);
      watch(file, plan, account);
      return;
    }
  }

  const before = plan.actions.length;
  addFreeze(file, plan, holder, entry, ids, cap, { channel });
  // Never send a refused request again.
  const repeat = plan.actions.slice(before).some((a) => rejected.some((r) => sameRequest(r.request, a.action)));
  if (repeat) {
    plan.actions.splice(before);
    ask(file, plan, last.reason === 'EVIDENCE_MISSING' ? 'PAYMENT_PROOF' : 'HOW_IT_HAPPENED');
    plan.notes.push(`The bank refused the freeze on ${account} (${last.reason}); nothing new to send yet.`);
  }
}

// ---------- Risk and judge ----------

// The mlserver's /analyze score (risk.involvement, risk.factorsFor) goes first: in D4, D6 and D9 the accounts
// still holding the money showed none of the hand-made signals below, but /analyze marked them "likely".
const ANALYZE_FOR = new Set(['NEW_SENDER', 'UNUSUAL_AMOUNT', 'VERY_UNUSUAL_AMOUNT', 'SIM_CHANGED', 'PASSED_ON', 'SEVERAL_NEW_SENDERS', 'SPLIT_UP']);

export function riskyHolder({ risk = {} }) {
  if (risk.involvement === 'likely') return true;
  if (risk.involvement === 'unlikely') return false;
  const analyzeFor = (risk.factorsFor ?? []).filter((f) => ANALYZE_FOR.has(f?.code ?? f)).length;
  if (analyzeFor >= 2) return true;
  const flags = [
    risk.accountAgeDays !== null && risk.accountAgeDays < 30,
    risk.simChangedHoursAgo !== null && risk.simChangedHoursAgo <= 72,
    (Array.isArray(risk.newPayers) ? risk.newPayers.length : risk.newPayers) >= 3,
    risk.movedOutWithinMinutes !== null && risk.movedOutWithinMinutes <= 60,
  ];
  return risk.dealtBefore !== true && flags.filter(Boolean).length >= 2;
}

async function consult(file, plan, mode, action, amount, judge, sheets) {
  let similar = [];
  try {
    similar = await findSimilarCorrections(file, action, { sheets });
  } catch (err) {
    console.error('corrections not loaded:', err.message);
  }
  const corrections = [...new Map([...file.corrections, ...similar].map((c) => [c.id, c])).values()].slice(0, 2);
  // Corrections that contradict each other are no guidance, so the judge doesn't see them either.
  const holding = file.freezes.some((f) => f.status === 'ACTIVE');
  const result = await runJudge(file, mode, {
    corrections: corrections.filter((c) => !c.conflict), amount, call: judge,
    confirmIf: (r) => holding && r.verdict === 'NOT_THEFT',
  });
  plan.confidence = result.confidence;
  plan.factorsFor = result.factorsFor;
  plan.factorsAgainst = result.factorsAgainst;
  plan.unsureAbout = [...result.unsureAbout];
  // Giving money back to a thief can't be undone, so that needs more than an ordinary no.
  // Only the medium model's confident "not a theft" may lift a freeze we placed (seen in D2: a light "no" after
  // "I sent it myself" tried to release a correct freeze).
  const undoes = result.verdict === 'NOT_THEFT' && holding;
  const confirmed = !undoes || (result.tier === 'medium' && result.confidence >= LIMITS.confidence);
  if (undoes && !confirmed) plan.unsureAbout.push('Only a second, stronger opinion may lift our own freeze, and it did not confirm.');
  const verdict = !confirmed || result.confidence < (undoes ? LIMITS.confidence : STRONG_VERDICT) ? 'UNSURE' : result.verdict;
  return applyCorrectionGuidance(plan, corrections, verdict);
}

// ---------- Theft ----------

// Asked again before it ends, so the same money has two requests for a while.
const isRenewal = (file, accountId, amount) =>
  file.freezes.some((f) => f.accountId === accountId && f.amount === amount && f.status === 'ACTIVE' && isTemporary(f));

// Not a theft after all: what we froze belongs to somebody innocent, so it goes back before the case closes.
function undoFreezes(file, plan, sheets) {
  for (const freeze of file.freezes.filter((f) => f.status === 'ACTIVE' && f.freezeId)) {
    const sent = ofType(file, 'RELEASE_FREEZE').filter((a) => a.request.freeze_id === freeze.freezeId);
    if (sent.some(isPending)) plan.waiting = true;
    if (sent.some((a) => !isRejected(a))) continue;
    const holder = holderOf(file, freeze.accountId);
    const entry = (sheets[holder.bankId]?.release ?? []).find((e) => !proofOf(file, e.evidence, holder).missing.length);
    if (sent.length || !entry) {
      plan.notes.push(`We could not lift our freeze on ${freeze.accountId}. An officer has to look at it.`);
      continue;
    }
    const evidence = allProof(file, holder);
    cite(plan, entry.documentId, evidence);
    plan.actions.push({
      key: keys.release(freeze.freezeId),
      action: { type: 'RELEASE_FREEZE', freeze_id: freeze.freezeId, evidence, reason: 'The caller\'s own account shows that this was not a theft.' },
    });
  }
  if (plan.actions.some((a) => a.action.type === 'RELEASE_FREEZE')) return finish(plan, 'RELEASE', 'This is not a theft after all, so we lift our own freeze.');
  if (plan.waiting) return finish(plan, 'WAIT', 'Waiting for the bank to lift our freeze.');
  // The bank kept the money frozen: close on what is really held, so the caller and the bank hear the truth.
  const stillHeld = file.freezes.filter((f) => f.status === 'ACTIVE');
  if (stillHeld.length) {
    plan.unsureAbout.push('We judged this not a theft, but the bank refused to lift our freeze. An officer should review it.');
    return closeTheft(file, plan, stillHeld, 'The bank kept the money frozen, so the case closes on what is held.');
  }
  return closeWith(file, plan, 'REJECTED', 'The records and the story do not show a theft.');
}

async function theft(file, plan, sheets, judge) {
  const live = file.freezes.filter((f) => LIVE.includes(f.status) && !(f.status === 'REQUESTED' && isRenewal(file, f.accountId, f.amount)));
  const pending = file.actions.filter((a) => isPending(a) && ['REQUEST_FREEZE', 'CONFIRM_FREEZE', 'ESCALATE'].includes(a.type));
  const waitingAnswer = file.asked.some((a) => ['WAITING', 'LATER'].includes(a.status) && askState(file, a.info) === 'waiting');

  if (file.stolenTotal === 0) {
    // With an amount, the owner's own report can still show which payment it was. Without one there is nothing to wait for.
    if (file.callers.length && file.callers.every((c) => c.reading.aboutSomeoneElse && c.reading.amounts.length)) {
      return finish(plan, 'WAIT', 'Somebody else reports this. The owner of the account has to confirm which money is missing.');
    }
    if (waitingAnswer || file.actions.some((a) => isPending(a) && a.type !== 'WATCH_ACCOUNT')) {
      return finish(plan, 'WAIT', 'Waiting before we can say which money is missing.');
    }
    if (!file.holders.length) {
      ask(file, plan, 'TRANSACTION_ID');
      if (plan.actions.length || plan.waiting) return openPlan(plan, 'Waiting for the transfer id.');
    }
    if (file.holders.some((h) => !h.checked)) return finish(plan, 'WAIT', 'The money trail is not complete yet.');
    return closeWith(file, plan, 'REJECTED', 'The bank records show no stolen transfer.');
  }

  if (ofType(file, 'RELEASE_FREEZE').length) return undoFreezes(file, plan, sheets); // decided before, stays decided

  // Committed = live freezes, plus requests on their way that have no freeze row yet.
  const committed = new Map();
  for (const f of live) committed.set(f.accountId, (committed.get(f.accountId) ?? 0) + f.amount);
  for (const a of pending.filter((p) => p.type === 'REQUEST_FREEZE' && !isRenewal(file, p.request.account_id, p.request.amount))) {
    const id = a.request.account_id;
    if (!live.some((f) => f.accountId === id && f.status === 'REQUESTED')) {
      committed.set(id, (committed.get(id) ?? 0) + a.request.amount);
    }
  }
  let left = file.stolenTotal - [...committed.values()].reduce((a, b) => a + b, 0);
  plan.held = [
    ...live,
    ...pending.filter((p) => p.type === 'REQUEST_FREEZE' && !live.some((f) => f.accountId === p.request.account_id))
      .map((p) => ({ accountId: p.request.account_id, amount: p.request.amount, basis: p.request.basis })),
  ];

  const candidates = [];
  for (const holder of file.holders) {
    const have = committed.get(holder.accountId) ?? 0;
    const amount = Math.min(holder.stillHere - have, left, holder.freezeLimit ?? Infinity);
    if (amount <= 0) continue;
    const block = blockOf(file, holder.accountId);
    if (block === 'pending') plan.waiting = true;
    else if (block) plan.notes.push(`${holder.accountId}: ${block}`);
    else if (!sheets[holder.bankId]) plan.notes.push(`No rule sheet for the bank of ${holder.accountId}.`);
    else {
      candidates.push({ holder, amount, committed: have });
      left -= amount;
    }
  }

  const review = live.filter((f) => f.status === 'UNDER_REVIEW');
  const temporary = live.filter((f) => f.status === 'ACTIVE' && isTemporary(f));
  // Rule changes: the decision to freeze stands, only its basis is renewed.
  for (const freeze of review) confirmStep(file, plan, sheets, freeze);

  if (candidates.length || temporary.length) {
    const amount = Math.max(file.stolenTotal, ...candidates.map((c) => c.amount));
    const verdict = await consult(file, plan, 'theft', candidates.length ? 'FREEZE' : 'CONFIRM', amount, judge, sheets);
    if (verdict === 'NOT_THEFT') {
      if (pending.length) return finish(plan, 'WAIT', 'This does not look like theft; waiting for the open requests.');
      if (storyIsComing(file)) return finish(plan, 'WAIT', 'This does not look like theft, but we hear the caller out first.');
      return undoFreezes(file, plan, sheets);
    }
    const unsure = verdict === 'UNSURE';
    for (const candidate of candidates) {
      // A theft of another case reached this account too: enough to hold the money for a while, never for good.
      // An officer said such a case was missed or slow: act on the reversible step now.
      const risky = plan.urgent || riskyHolder(candidate.holder) || otherTheftsAt(file, candidate.holder.accountId) > 0;
      if (!unsure || risky) holderStep(file, plan, sheets[candidate.holder.bankId], candidate, unsure);
      else ask(file, plan, 'HOW_IT_HAPPENED');
      if (unsure || plan.urgent) watch(file, plan, candidate.holder.accountId);
    }
    for (const freeze of temporary) {
      // Never permanent on an unsure story. Under an officer's caution the doubt is the story only, so the rule's
      // complete confirm proof (e.g. a police report) still confirms; confirmStep asks for whatever is missing.
      if (unsure && !plan.cautionCapped) ask(file, plan, 'HOW_IT_HAPPENED');
      else confirmStep(file, plan, sheets, freeze);
    }
    if (plan.actions.length || plan.waiting || pending.length) return openPlan(plan, 'Waiting for answers before the next step.');
    if (temporary.length) return finish(plan, 'WAIT', 'The temporary freeze holds while we look for the missing proof.');
    if (unsure) return finish(plan, 'WAIT', 'Not sure it is a theft, so we only watch the account.');
    // A sure theft with nothing left to try.
    return closeTheft(file, plan, heldFreezes(file, false));
  }

  if (plan.actions.length || plan.waiting || pending.length || live.some((f) => ['REQUESTED', 'STARTING'].includes(f.status))) {
    return openPlan(plan, 'Waiting for the result of an open request.');
  }
  if (!file.holders.length && !file.cashedOut) return finish(plan, 'WAIT', 'The money is still being traced.');
  if (review.length) return finish(plan, 'WAIT', 'A freeze is under review and needs more proof.');
  // We froze on the first message. The caller's story can still show that nobody stole anything.
  if (live.length || file.freezes.some((f) => f.status === 'RELEASED')) {
    if (storyIsComing(file)) return finish(plan, 'WAIT', 'The money is held. We hear the caller out before we close.');
    if ((await consult(file, plan, 'theft', 'CLOSE', file.stolenTotal, judge, sheets)) === 'NOT_THEFT') return undoFreezes(file, plan, sheets);
  }
  // The caller paid a shop: nothing to freeze there, but is it a theft or a quarrel about a purchase?
  if (file.holders.some((h) => h.risk.shop === 'yes' && file.stolenTransfers.some((t) => t.to === h.accountId))) {
    const verdict = await consult(file, plan, 'theft', 'CLOSE', file.stolenTotal, judge, sheets);
    if (storyIsComing(file)) return finish(plan, 'WAIT', 'The money went to a shop. We hear the caller out first.');
    if (verdict === 'NOT_THEFT') return closeWith(file, plan, 'REJECTED', 'This was a payment to a shop, not a theft.');
  }
  return closeTheft(file, plan, heldFreezes(file, false));
}

// ---------- Release request ----------

// The code goes to the phone registered on the account. Only its owner can tell us what it says.
function proveWithCode(file, plan, accountId) {
  const sent = ofType(file, 'SEND_CODE').find((a) => a.request.account_id === accountId);
  if (!sent) plan.actions.push({ key: `code:${accountId}:1`, action: { type: 'SEND_CODE', account_id: accountId } });
  else if (isPending(sent)) plan.waiting = true;
  else if (statusOf(sent) === 'done') ask(file, plan, 'ONE_TIME_CODE');
}

// A rule change after the case was closed: without a new confirmation the freeze would no longer count.
function confirmAgain(file, plan, sheets) {
  for (const freeze of file.freezes.filter((f) => f.status === 'UNDER_REVIEW')) confirmStep(file, plan, sheets, freeze);
  return openPlan(plan, 'The case is closed.');
}

async function release(file, plan, sheets, judge) {
  const target = file.releaseTarget;
  if (!target) return finish(plan, 'WAIT', 'Looking for the freeze the caller means.');
  const freeze = file.freezes.find((f) => f.freezeId === target.freezeId);
  const sent = ofType(file, 'RELEASE_FREEZE').filter((a) => a.request.freeze_id === target.freezeId);
  if (freeze?.status === 'RELEASED' || sent.some((a) => statusOf(a) === 'done')) {
    return closeWith(file, plan, 'RELEASED', 'The freeze has been lifted.', target.amount);
  }
  if (sent.some(isPending)) return finish(plan, 'WAIT', 'Waiting for the bank to lift the freeze.');
  if (sent.some((a) => a.reason === 'FREEZE_ENDED')) {
    return closeWith(file, plan, 'RELEASED', 'The freeze had already ended, so the money is free.', target.amount);
  }
  if (sent.some(isRejected)) return closeWith(file, plan, 'RELEASE_REFUSED', 'The bank refused to lift the freeze.', target.amount);

  if (askState(file, 'SOURCE_OF_MONEY') === 'waiting') return finish(plan, 'WAIT', 'Waiting to hear where the money came from.');

  const verdict = await consult(file, plan, 'release', 'RELEASE', target.amount, judge, sheets);
  if (verdict === 'KEEP') return closeWith(file, plan, 'RELEASE_REFUSED', 'The frozen money does not look like the caller\'s own.', target.amount);

  const holder = holderOf(file, target.accountId);
  const owns = file.callers.some((c) => c.ownsAccount && c.accounts.includes(target.accountId));
  const gave = (info) => file.evidence.some((e) => e.info === info);
  const simChanged = (target.facts.simChangedHoursAgo ?? holder.risk.simChangedHoursAgo ?? Infinity) <= 72;
  const trusted = owns || (gave('ONE_TIME_CODE') && gave('RECENT_ACTIVITY') && !simChanged);

  if (verdict === 'RELEASE' && plan.confidence >= LIMITS.confidence && trusted) {
    const sheet = sheets[holder.bankId];
    const options = rank((sheet?.release ?? []).map((entry) => {
      const kinds = proofOf(file, entry.evidence, { ...holder, traceRefs: target.traceRef ? [target.traceRef] : holder.traceRefs });
      return { entry, ...kinds };
    }));
    const ready = options.find((o) => !o.missing.length);
    if (ready) {
      cite(plan, ready.entry.documentId, ready.ids);
      plan.actions.push({
        key: keys.release(target.freezeId),
        action: {
          type: 'RELEASE_FREEZE', freeze_id: target.freezeId, evidence: ready.ids,
          reason: plan.factorsFor[0] ?? 'The records show the money is the account owner\'s own.',
        },
      });
      return openPlan(plan, '');
    }
    for (const kind of options[0]?.missing ?? []) ask(file, plan, kind === 'STATEMENT' ? 'SOURCE_OF_MONEY' : ASK_FOR[kind] ?? 'SOURCE_OF_MONEY');
    if (!options.length) plan.notes.push('No bank rule for lifting this freeze was found.');
  } else {
    if (!trusted) {
      plan.notes.push('The caller has not shown that the account is theirs.');
      if (!simChanged) proveWithCode(file, plan, target.accountId);
      ask(file, plan, 'RECENT_ACTIVITY');
    }
    ask(file, plan, 'SOURCE_OF_MONEY');
    ask(file, plan, 'PAYMENT_PROOF');
  }
  if (plan.actions.length || plan.waiting) return openPlan(plan, 'Waiting for the caller\'s proof.');
  return closeWith(file, plan, 'RELEASE_REFUSED', 'There is not enough proof to lift the freeze.', target.amount);
}

// ---------- Entry ----------

async function withSheets(file, sheets) {
  const accounts = [file.releaseTarget?.accountId, ...file.freezes.map((f) => f.accountId)].filter(Boolean);
  const banks = uniq([...file.holders.map((h) => h.bankId), ...accounts.map((id) => holderOf(file, id).bankId)])
    .filter((id) => id && !sheets[id]);
  if (!banks.length) return sheets;
  const loaded = await Promise.all(
    banks.map((id) =>
      getRuleSheet(id, file.runPk).catch((err) => {
        console.error(`no rule sheet for ${id}:`, err.message);
        return null;
      }),
    ),
  );
  return { ...sheets, ...Object.fromEntries(banks.map((id, i) => [id, loaded[i]]).filter(([, s]) => s)) };
}

const isDuplicate = (file) => Boolean(file.duplicateOf);

/**
 * @param {object} caseFile CaseFile (types.js)
 * @param {{sheets?: object, judge?: Function}} [options] sheets: { [bankId]: RuleSheet }. judge: tests only.
 * @returns {Promise<object>} Plan
 */
export async function decide(caseFile, options) {
  const plan = await decideCase(caseFile, options);
  if (config.SHADOW_MODEL === 'on') shadow(caseFile, plan.decision);
  return plan;
}

// Not awaited, and it gets copies: a shadow model can't change or delay a decision.
function shadow(caseFile, decision) {
  Promise.resolve()
    .then(() => observe(patternOf(caseFile, decision.action, { documentId: decision.documentId }), structuredClone(decision), { caseId: caseFile.caseId }))
    .catch((err) => console.error('shadow model:', err.message));
}

async function decideCase(caseFile, { sheets = {}, judge } = {}) {
  const plan = draft();
  plan.notes.push(...(caseFile.unsureAbout ?? []));
  if (caseFile.closed) return confirmAgain(caseFile, plan, await withSheets(caseFile, sheets));
  if (isDuplicate(caseFile)) return closeWith(caseFile, plan, 'DUPLICATE', 'Another case already covers this theft.');
  if (caseFile.deadlines.some((d) => d.kind === 'RUN_ENDS' && d.passed)) return closeAtRunEnd(caseFile, plan);

  if (caseFile.kind === 'UNKNOWN') {
    if (!caseFile.asked.length) ask(caseFile, plan, 'HOW_IT_HAPPENED');
    return openPlan(plan, 'Waiting to learn what the caller needs.');
  }
  if (caseFile.traced === false) return finish(plan, 'WAIT', 'The money is still being traced.');
  const all = await withSheets(caseFile, sheets);
  return caseFile.kind === 'THEFT' ? theft(caseFile, plan, all, judge) : release(caseFile, plan, all, judge);
}
