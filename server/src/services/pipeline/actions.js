// PART B (decision + action): F12 safety check, carrying out a Plan, freeze upkeep, rule changes.
// checkPlan is code only: no AI answer can freeze or release money without passing it.
import { query } from '../../db.js';
import { applyRuleChange } from '../bankRules.js';
import { addStep, recordDecision, updateCase } from '../caseRecords.js';
import { bankOfAccount, closeCase, startAction } from '../cityActions.js';
import { maskText } from '../phoneMask.js';
import { recordInfluence } from './corrections.js';
import { advanceCase } from './orchestrator.js';
import { clearRuleSheets } from './ruleSheet.js';
import { RENEW_BEFORE_MINUTES } from './types.js';

// ---------- Small helpers ----------

const HELD = ['STARTING', 'ACTIVE', 'UNDER_REVIEW']; // freeze statuses that hold money
const OPEN = ['pending', 'sent', 'unknown']; // actions without a result yet
const OUTCOMES = ['RECOVERED', 'PARTIAL', 'LOST', 'REJECTED', 'DUPLICATE', 'RELEASED', 'RELEASE_REFUSED'];
const ASK_INFO = [
  'TRANSACTION_ID', 'AMOUNT_AND_TIME', 'RECIPIENT', 'PAYMENT_PROOF', 'ONE_TIME_CODE', 'RECENT_ACTIVITY',
  'POLICE_REPORT', 'HOW_IT_HAPPENED', 'SOURCE_OF_MONEY',
];
const PREFIX = { 'BC-': 'BCB', 'DW-': 'DOEL', 'NB-': 'NEON', 'OH-': 'OHB', 'SK-': 'SKY' }; // as in migration 001
const SIM_HOURS = 72;

const taka = (n) => `${Number(n).toLocaleString('en-US')} taka`;
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isAmount = (v) => Number.isInteger(v) && v > 0;
const sum = (list) => list.reduce((total, item) => total + item.amount, 0);

const holderOf = (file, account) => file.holders.find((h) => h.accountId === account);
const bankOf = (file, account) => holderOf(file, account)?.bankId ?? PREFIX[account?.slice(0, 3)] ?? null;

function describe(action) {
  const { type, account_id: account, amount, freeze_id: freeze, info, outcome } = action;
  if (type === 'REQUEST_FREEZE' || type === 'ESCALATE') return `${type} ${taka(amount)} in ${account}`;
  return [type, freeze ?? info ?? account ?? outcome].filter(Boolean).join(' ');
}

// ---------- Evidence ----------

// Does this id prove this kind for this account, as far as the case file knows?
function proves(file, id, kind, account) {
  const holder = holderOf(file, account);
  const items = file.evidence.filter((e) => e.id === id && e.kind === kind);
  const ofAccount = items.some((e) => e.accountId === null || e.accountId === account);
  if (kind === 'TRACE') {
    const target = file.releaseTarget;
    if (target?.accountId === account && target.traceRef === id) return true;
    return Boolean(holder?.traceRefs.includes(id)) || items.some((e) => e.accountId === account);
  }
  if (kind === 'FILE') return file.evidence.some((e) => e.id === id && ['FILE', 'POLICE_REPORT'].includes(e.kind));
  if (kind === 'ACCOUNT_CHECK') return id === account && (Boolean(holder?.checked) || items.length > 0);
  if (kind === 'APPROVAL') return ofAccount;
  return items.length > 0; // statements and files belong to the case, not to one account
}

const knownId = (file, id) =>
  file.evidence.some((e) => e.id === id) || file.releaseTarget?.traceRef === id || file.holders.some((h) => h.traceRefs.includes(id) || (h.checked && h.accountId === id));

// Why the request's evidence doesn't meet the rule, or null.
function evidenceProblem(file, entry, request, account) {
  const ids = request.evidence;
  if (!Array.isArray(ids)) return 'the request has no evidence list';
  const unknown = ids.filter((id) => !knownId(file, id));
  if (unknown.length) return `evidence ${unknown.join(', ')} is not in the case`;
  const missing = entry.evidence.filter((kind) => !ids.some((id) => proves(file, id, kind, account)));
  return missing.length ? `${entry.documentId} needs ${missing.join(' and ')}` : null;
}

// ---------- Freezes ----------

// Money already frozen or asked for, each request counted once. A temporary freeze and its renewal hold the same money.
function heldMoney(file) {
  const isRenewal = (account, amount) =>
    file.freezes.some((f) => f.accountId === account && f.amount === amount && f.kind === 'TEMPORARY' && f.status === 'ACTIVE');
  const open = file.actions
    .filter((a) => a.type === 'REQUEST_FREEZE' && OPEN.includes(a.status) && !isRenewal(a.request.account_id, a.request.amount))
    .map((a) => ({ account: a.request.account_id, amount: a.request.amount, basis: a.request.basis }));
  const unmatched = [...open];
  const held = [...open];
  for (const f of file.freezes) {
    const item = { account: f.accountId, amount: f.amount, basis: f.basis, freeze: f };
    if (HELD.includes(f.status)) held.push(item);
    else if (f.status === 'REQUESTED' && !isRenewal(f.accountId, f.amount)) {
      const i = unmatched.findIndex((o) => o.account === f.accountId && o.amount === f.amount);
      if (i >= 0) unmatched.splice(i, 1);
      else held.push(item);
    }
  }
  return held;
}

const endsSoon = (file, freeze) =>
  freeze.kind === 'TEMPORARY' && Boolean(freeze.expiresAt) && Date.parse(freeze.expiresAt) - Date.parse(file.now) <= RENEW_BEFORE_MINUTES * 60_000;

// "23:30".."06:00" goes across midnight. Both ends are inside the window, as in decide.js.
function inWindow(now, { from, to }) {
  const at = now.slice(11, 16);
  return from <= to ? at >= from && at <= to : at >= from || at <= to;
}

// `total`: what the account would hold with this request, so splitting can't get around a limit.
function entryProblem(file, entry, action, { total, ruleTotal }) {
  const { account_id: account, amount, channel } = action;
  if (entry.appliesAbove !== null && total <= entry.appliesAbove) return `${entry.documentId} is only for more than ${taka(entry.appliesAbove)}`;
  if (entry.appliesUpTo !== null && total > entry.appliesUpTo) return `${entry.documentId} is only for up to ${taka(entry.appliesUpTo)}`;
  const proof = evidenceProblem(file, entry, action, account);
  if (proof) return proof;
  if (entry.maxPerRequest !== null && amount > entry.maxPerRequest) return `more than ${taka(entry.maxPerRequest)} in one request`;
  if (entry.maxTotal !== null && ruleTotal > entry.maxTotal) return `more than ${taka(entry.maxTotal)} in total under ${entry.documentId}`;
  if (entry.approvalAbove !== null && total > entry.approvalAbove && !action.evidence.some((id) => proves(file, id, 'APPROVAL', account))) {
    return `above ${taka(entry.approvalAbove)} an approval is needed first`;
  }
  const wanted = entry.channel && inWindow(file.now, entry.channel) ? entry.channel.value : undefined;
  // A bank that refused the channel knows better than our clock: the other choice may be tried.
  const refused = file.actions.filter((a) => a.reason === 'WRONG_CHANNEL' && a.request.account_id === account).at(-1);
  const flipped =
    refused && (refused.request.channel ?? undefined) !== (channel ?? undefined) && (channel == null || channel === (entry.channel?.value ?? 'NIGHT'));
  if ((channel ?? undefined) !== wanted && !flipped) {
    return wanted ? `the request must use channel ${wanted} at this time` : `channel ${channel} is not wanted`;
  }
  return null;
}

function checkFreeze(file, action, sheets, state) {
  const { account_id: account, amount, basis } = action;
  if (!isText(account) || !isAmount(amount) || !isText(basis)) return 'the request is not complete';
  const holder = holderOf(file, account);
  if (!holder) return 'no stolen money was traced to this account';
  const sheet = sheets[holder.bankId];
  if (!sheet) return `no rule sheet for ${holder.bankId}`;
  const entries = sheet.freeze.filter((e) => e.documentId === basis);
  if (!entries.length) return `${basis} does not allow a freeze at ${holder.bankId}`;

  // A temporary freeze that ends soon may be asked for again: it doesn't count twice.
  const renewed = file.freezes.find((f) => f.accountId === account && HELD.includes(f.status) && endsSoon(file, f) && !state.renewed.has(f));
  const held = state.held.filter((h) => !state.renewed.has(h.freeze) && (!renewed || h.freeze !== renewed));
  const here = held.filter((h) => h.account === account);

  const open = file.actions.some(
    (a) => a.type === 'REQUEST_FREEZE' && OPEN.includes(a.status) && a.request.account_id === account && a.request.amount === amount,
  );
  if (open) return 'the same request is still open';
  if (state.planned.has(`${account}|${amount}`) && !entries.some((e) => e.maxPerRequest === amount)) {
    return 'the same request is already in this plan';
  }
  const requestedBefore =
    file.actions.some((a) => a.type === 'REQUEST_FREEZE' && a.request.account_id === account && a.status !== 'rejected') ||
    file.freezes.some((f) => f.accountId === account && f.status !== 'REJECTED') ||
    state.held.some((h) => h.account === account);
  if (entries.some((e) => e.oneRequestPerAccount) && requestedBefore) return `${holder.bankId} takes only one request per account`;

  if (amount + sum(here) > holder.stillHere) return `more than the ${taka(holder.stillHere)} of stolen money still in the account`;
  // freezeLimit already counts earlier freezes, also those of other cases, but not the rest of this plan.
  const alsoAsked = state.held.filter((h) => h.planned && h.account === account);
  if (!renewed && holder.freezeLimit !== undefined && amount + sum(alsoAsked) > holder.freezeLimit) {
    return `only ${taka(holder.freezeLimit)} in the account can still be frozen`;
  }
  if (amount + sum(held) > file.stolenTotal) return `the freezes would be more than the ${taka(file.stolenTotal)} stolen`;

  const totals = {
    total: amount + sum(here),
    ruleTotal: amount + sum(held.filter((h) => h.basis === basis && bankOf(file, h.account) === holder.bankId)),
  };
  const problems = entries.map((entry) => entryProblem(file, entry, action, totals));
  if (!problems.includes(null)) return problems[0];

  state.held.push({ account, amount, basis, planned: true });
  state.planned.add(`${account}|${amount}`);
  if (renewed) state.renewed.add(renewed);
  return null;
}

const freezeOf = (file, freezeId) => file.freezes.find((f) => f.freezeId !== null && f.freezeId === freezeId);

function checkConfirm(file, action, sheets) {
  const freeze = freezeOf(file, action.freeze_id);
  if (!freeze || !HELD.includes(freeze.status)) return 'there is no such freeze to confirm';
  if (freeze.kind === 'PERMANENT' && freeze.status !== 'UNDER_REVIEW') return 'the freeze is already permanent';
  // Under review because its document was replaced: the old document can't carry it any more. Seen in test-8:
  // confirms sent under DW-C11 in the seconds before the new rule sheet was ready were refused (BASIS_INVALID).
  if (freeze.status === 'UNDER_REVIEW' && freeze.basis && action.basis === freeze.basis) {
    return `${freeze.basis} was replaced, so the freeze must be confirmed under the new document`;
  }
  const bankId = bankOf(file, freeze.accountId);
  const fits = (e) => e.maxTotal === null || freeze.amount <= e.maxTotal;
  let entries = (sheets[bankId]?.confirm ?? []).filter((e) => e.documentId === action.basis);
  // After a rule change the new document may only have a rule for freezing: that one then carries the old freeze.
  if (freeze.status === 'UNDER_REVIEW' && !(sheets[bankId]?.confirm ?? []).some(fits)) {
    entries = (sheets[bankId]?.freeze ?? []).filter((e) => e.documentId === action.basis && e.kind !== 'TEMPORARY');
  }
  if (!entries.length) return `${action.basis} does not allow a confirmation at ${bankId}`;
  const problems = entries.map(
    (entry) =>
      evidenceProblem(file, entry, action, freeze.accountId) ??
      (entry.maxTotal !== null && freeze.amount > entry.maxTotal ? `${entry.documentId} is only for up to ${taka(entry.maxTotal)}` : null),
  );
  return problems.includes(null) ? null : problems[0];
}

// The owner asks, or somebody proves with a code and recent activity that the account is theirs.
function identityProblem(file, account) {
  if (file.callers.some((c) => c.ownsAccount && c.accounts.includes(account))) return null;
  const gave = (info) => file.evidence.some((e) => e.info === info && (e.accountId === null || e.accountId === account));
  if (!gave('ONE_TIME_CODE') || !gave('RECENT_ACTIVITY')) return 'the caller has not shown that the account is theirs';
  const facts = [holderOf(file, account)?.risk, file.releaseTarget?.accountId === account ? file.releaseTarget.facts : null];
  const simChanged = facts.some((f) => typeof f?.simChangedHoursAgo === 'number' && f.simChangedHoursAgo < SIM_HOURS);
  return simChanged ? `the SIM changed in the last ${SIM_HOURS} hours, so a one-time code proves nothing` : null;
}

// A theft case holds only freezes that we asked for ourselves. Undoing our own mistake needs nobody's permission.
const isOurs = (file) => file.kind === 'THEFT';

function checkRelease(file, action, sheets) {
  const freeze = freezeOf(file, action.freeze_id);
  if (!freeze || !HELD.includes(freeze.status)) return 'there is no such freeze to release';
  if (!isText(action.reason)) return 'a release needs a reason';
  const bankId = bankOf(file, freeze.accountId);
  const entries = sheets[bankId]?.release ?? [];
  if (!entries.length) return `no document allows a release at ${bankId}`;
  const problems = entries.map((entry) => evidenceProblem(file, entry, action, freeze.accountId));
  if (!problems.includes(null)) return problems[0];
  return isOurs(file) ? null : identityProblem(file, freeze.accountId);
}

const WELL_FORMED = {
  ESCALATE: (a) => isText(a.account_id) && isAmount(a.amount) && Array.isArray(a.evidence),
  ASK_CALLER: (a) => ASK_INFO.includes(a.info),
  WATCH_ACCOUNT: (a) => isText(a.account_id) && Number.isInteger(a.minutes) && a.minutes >= 5 && a.minutes <= 30,
  SEND_CODE: (a) => isText(a.account_id),
  LIST_REQUESTS: () => true,
};

const CHECKS = { REQUEST_FREEZE: checkFreeze, CONFIRM_FREEZE: checkConfirm, RELEASE_FREEZE: checkRelease };

function checkClose(file, close) {
  if (!OUTCOMES.includes(close.outcome)) return `${close.outcome} is not an outcome`;
  if (!isText(close.messageToCaller) || !isText(close.reportToBank)) return 'the closing explanation is missing';
  if (['RECOVERED', 'PARTIAL'].includes(close.outcome) && !file.freezes.some((f) => HELD.includes(f.status))) {
    return `${close.outcome} needs a freeze that holds money`;
  }
  return null;
}

// An action whose key was already used is never sent again.
const used = (file, key) => file.actions.some((a) => a.key === key || a.key === `${file.caseId}:${key}`);

/**
 * Code-only check of every planned action against the facts and the rule sheets.
 * @param {Record<string, object>} sheets bank id -> RuleSheet
 * @returns {{plan: object, blocked: {action: object, reason: string}[]}}
 */
export function checkPlan(caseFile, plan, sheets = {}) {
  const state = { held: heldMoney(caseFile), planned: new Set(), renewed: new Set() };
  const blocked = [];
  const keysSeen = new Set();
  const actions = plan.actions.filter(({ key, action }) => {
    if (used(caseFile, key) || keysSeen.has(key)) return false;
    keysSeen.add(key);
    const check = CHECKS[action.type];
    const reason = check
      ? check(caseFile, action, sheets, state)
      : WELL_FORMED[action.type]?.(action)
        ? null
        : 'the action is not well formed';
    if (reason) blocked.push({ action, reason });
    return !reason;
  });

  let { close } = plan;
  if (close) {
    const reason = checkClose(caseFile, close);
    if (reason) {
      blocked.push({ action: { type: 'CLOSE', ...close }, reason });
      close = null;
    }
  }
  return { plan: { ...plan, actions, close }, blocked };
}

// ---------- Carrying out ----------

const bucket = (confidence) => (confidence < 0.5 ? 'low' : confidence < 0.75 ? 'medium' : 'high');

const signature = (action, documentId, evidenceIds, confidence) =>
  JSON.stringify([action, documentId ?? null, [...evidenceIds].sort(), bucket(Number(confidence))]);

// The last decision we recorded: from cases.judgement, or from the timeline if that has none (or no column yet).
async function lastDecision(caseId) {
  try {
    const { rows } = await query("SELECT judgement->>'recorded' AS recorded FROM cases WHERE id = $1", [caseId]);
    if (rows[0]?.recorded) return rows[0].recorded;
  } catch (err) {
    if (err.code !== '42703') throw err; // undefined column: migration 003 not applied
  }
  const { rows } = await query(
    `SELECT title, document_id, evidence_ids, confidence FROM case_steps
     WHERE case_id = $1 AND actor = 'ai' AND data ? 'factorsFor' ORDER BY id DESC LIMIT 1`,
    [caseId],
  );
  const step = rows[0];
  return step ? signature(step.title, step.document_id, step.evidence_ids, step.confidence) : null;
}

async function recordIfChanged(caseId, decision, bankId) {
  const now = signature(decision.action, decision.documentId, decision.evidenceIds, decision.confidence);
  if ((await lastDecision(caseId)) === now) return;
  await recordDecision(caseId, { ...decision, bankId });
  try {
    await query(
      `UPDATE cases SET judgement = COALESCE(judgement, '{}'::jsonb) || jsonb_build_object('recorded', $2::text) WHERE id = $1`,
      [caseId, now],
    );
  } catch (err) {
    if (err.code !== '42703') throw err;
  }
}

// One step per blocked proposal, however often the same one comes back.
async function recordBlocked(caseFile, { action, reason }) {
  const title = `AI proposed ${describe(action)} → blocked: ${reason}`;
  const { rows } = await query("SELECT 1 FROM case_steps WHERE case_id = $1 AND actor = 'ai' AND title = $2 LIMIT 1", [
    caseFile.caseId,
    maskText(title),
  ]);
  if (rows[0]) return;
  const account = action.account_id ?? freezeOf(caseFile, action.freeze_id)?.accountId;
  await addStep(caseFile.caseId, {
    actor: 'ai',
    title,
    documentId: action.basis,
    bankId: bankOf(caseFile, account) ?? undefined,
    data: { blocked: true, action, reason },
  });
}

// Slow ones first.
const ORDER = { REQUEST_FREEZE: 0, CONFIRM_FREEZE: 0, RELEASE_FREEZE: 0, ESCALATE: 1, ASK_CALLER: 2, SEND_CODE: 2, WATCH_ACCOUNT: 4 };

export async function executePlan(caseFile, plan, blocked = []) {
  const { caseId } = caseFile;
  const account = plan.actions.map((a) => a.action.account_id).find(Boolean);
  await recordIfChanged(caseId, plan.decision, (account && bankOf(caseFile, account)) || undefined);
  for (const match of plan.corrections ?? []) await recordInfluence(caseId, match); // O3
  const flags = [plan.urgent && 'urgent', plan.corrections?.some((c) => c.conflict) && 'unsure'].filter(Boolean);
  if (flags.length) await updateCase(caseId, { addFlags: flags });
  for (const item of blocked) await recordBlocked(caseFile, item);

  const ordered = [...plan.actions].sort((a, b) => (ORDER[a.action.type] ?? 3) - (ORDER[b.action.type] ?? 3));
  const results = await Promise.allSettled(ordered.map(({ key, action }) => startAction(caseId, action, key)));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason; // don't close a case whose actions didn't all start

  if (plan.close) await closeCase(caseId, plan.close);
}

// ---------- Freeze upkeep ----------

const cityTime = (ms) => `${new Date(ms + 6 * 3600_000).toISOString().slice(0, 19)}+06:00`;

/**
 * Fills freezes.expires_city_at of accepted temporary freezes (Part A's deadline sweep reads it), also after a
 * renewal, and puts it into the case file.
 */
export async function noteFreezeAccepted(caseFile, sheets) {
  const { rows } = await query(
    `SELECT f.id, f.city_freeze_id, f.bank_id, f.basis, f.expires_city_at, array_agg(a.ready_at) AS accepted_at
     FROM freezes f
     LEFT JOIN actions a ON a.case_id = f.case_id AND a.type = 'REQUEST_FREEZE' AND a.status = 'done'
       AND a.result->>'freeze_id' = f.city_freeze_id
     WHERE f.case_id = $1 AND f.kind = 'TEMPORARY' AND f.status IN ('STARTING','ACTIVE','UNDER_REVIEW')
     GROUP BY f.id`,
    [caseFile.caseId],
  );
  for (const row of rows) {
    const minutes = sheets[row.bank_id]?.freeze.find((e) => e.documentId === row.basis && e.temporaryMinutes)?.temporaryMinutes;
    if (!minutes) continue;
    const times = row.accepted_at.filter(Boolean).map((t) => Date.parse(t));
    // Without a time from the city, count from now, but only once.
    if (!times.length && row.expires_city_at) continue;
    const ends = (times.length ? Math.max(...times) : Date.parse(caseFile.now)) + minutes * 60_000;
    if (!Number.isFinite(ends) || Date.parse(row.expires_city_at) >= ends) continue;
    const expires = cityTime(ends);
    await query('UPDATE freezes SET expires_city_at = $2, updated_at = now() WHERE id = $1', [row.id, expires]);
    const known = caseFile.freezes.find((f) => f.freezeId === row.city_freeze_id);
    if (known) known.expiresAt = expires;
  }
}

/** FREEZE_LAPSED: decide again. Returns the case id to advance, or null. */
export async function onFreezeLapsed(event, ctx) {
  return ctx.caseId ?? null;
}

/** RULE_CHANGE: apply the change, new rule sheet, then advanceCase for the affected cases itself. */
export async function onRuleChange(event, ctx) {
  const { documentId } = await applyRuleChange(ctx.runPk, event);
  clearRuleSheets(event.bank);
  const { rows } = await query(
    `SELECT * FROM (
       SELECT c.id, c.status, EXISTS (SELECT 1 FROM freezes f WHERE f.case_id = c.id AND f.bank_id = $2 AND f.status = 'UNDER_REVIEW') AS review
       FROM cases c WHERE c.run_pk = $1 AND c.banks @> ARRAY[$2]::text[]) c
     WHERE review OR status <> 'closed'`, // a freeze under review doesn't count, also in a closed case
    [ctx.runPk, event.bank],
  );
  const title = `Checking the freeze again under ${documentId}`;
  for (const { id, review } of rows) {
    if (!review) continue;
    const seen = await query('SELECT 1 FROM case_steps WHERE case_id = $1 AND title = $2', [id, title]);
    if (!seen.rows[0]) await addStep(id, { actor: 'system', title, documentId, bankId: event.bank });
  }
  // Not inside any case's step, so waiting is safe, and a failure makes the worker try the event again.
  const results = await Promise.allSettled(rows.map(({ id }) => advanceCase(id, { trigger: 'RULE_CHANGE' })));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
}
