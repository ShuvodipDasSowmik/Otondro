// F9: where is the stolen money now? The ML service does the sums (investigation.js). This file decides what to ask it,
// keeps the answer with the case, and watches the accounts that still hold money.
import { query } from '../../db.js';
import { addStep, updateCase } from '../caseRecords.js';
import { bankOfAccount, startAction } from '../cityActions.js';
import { cityNow } from '../cityClock.js';
import { investigate, newRecords } from '../investigation.js';
import { maskPhones } from '../phoneMask.js';
import { chooseStolen } from './chooseStolen.js';
import { linkSharedAccounts } from './linkedCases.js';
import { withTraceLock } from './locks.js';

const WATCH_MINUTES = 30; // the longest the city allows
const HOUR_MS = 3_600_000;
const NIGHT_MS = 24 * HOUR_MS;
const FROZEN = ['STARTING', 'ACTIVE', 'UNDER_REVIEW'];
const ML_DOWN = 'The money trail is not known yet: the tracing service did not answer.';

// Look-ups of each case, in memory only: they hold bank data that we don't need to keep. After a restart they are
// simply read again.
const recordsOfCase = new Map();
export const rememberRecords = (caseId, records) => recordsOfCase.set(caseId, records);
export const forgetRecords = (caseId) => recordsOfCase.delete(caseId);

const taka = (amount) => `${amount.toLocaleString('en-US')} taka`;
const unique = (values) => [...new Set(values.filter(Boolean))];
const textsOf = (factors) => factors.map((f) => f.text);
const signs = (factors) => factors.map(({ code, text }) => ({ code, text }));

// The ML service being down must not stop a case: null, and the deadline check tries again.
async function ask(input) {
  try {
    return await investigate(input);
  } catch (err) {
    if (err.code !== 'ML_UNAVAILABLE') throw err;
    return null;
  }
}

// ---------- Facts ----------
// own: accounts of the person who lost the money. refs: payments named as stolen.
// Returns everything that is worth saving, see `toTrace`.
// sure: the ones we already counted as stolen before.
export async function findTheft({ own, refs, sure = [], amounts, records, ...run }) {
  let answer = await ask({ ...run, callerAccounts: own, reported: refs, records });
  const known = refs.map((ref) => records.transfers.get(ref)).filter(Boolean);
  // Money that came in to the caller's account is not what they lost.
  const named = known.filter((t) => !own.includes(t.to_account));
  const isTheirs = named.every((t) => own.includes(t.from_account));
  const unsure = [];
  if (named.length && !isTheirs) unsure.push('The payment left an account that we cannot confirm as the caller\'s.');

  // Only look for more payments in accounts that belong to the caller.
  const choice = isTheirs && answer
    ? chooseStolen({ named, sure, suggestions: answer.suggestions ?? [], amounts })
    : { refs: named.map((t) => t.ref), unsure: answer ? null : ML_DOWN };
  if (choice.unsure) unsure.push(choice.unsure);
  if (answer && choice.refs.join() !== refs.join()) {
    answer = await ask({ ...run, callerAccounts: own, reported: choice.refs, records });
  }
  const stolen = choice.refs.map((ref) => records.transfers.get(ref)).filter(Boolean);
  return { reported: choice.refs, victimAccount: stolen[0]?.from_account ?? null, unsure, answer };
}

// A release request: which freeze, and which payment was frozen?
export async function findFrozen({ own, amounts, records, ...run }) {
  let answer = await ask({ ...run, callerAccounts: own, records });
  const freezes = own.flatMap((id) => (records.accounts.get(id)?.account.freezes ?? []).filter((f) => FROZEN.includes(f.status)));
  const freeze = freezes.find((f) => amounts.includes(f.amount)) ?? freezes[0];
  if (!freeze) return { frozen: null, unsure: [answer ? 'We found no freeze on the accounts of this caller.' : ML_DOWN], answer };

  const incoming = records.accounts.get(freeze.account_id).transfers.filter((t) => t.dir === 'IN'); // newest first
  const payment = incoming.find((t) => t.amount === freeze.amount) ?? incoming.find((t) => t.amount > freeze.amount);
  const unsure = [];
  if (freezes.length > 1 && !amounts.includes(freeze.amount)) unsure.push('There are several freezes, and the caller did not say which one.');
  if (payment) answer = await ask({ ...run, callerAccounts: own, assess: [payment.ref], records });
  else unsure.push('We found no payment that fits the frozen amount.');
  return { frozen: { freeze, payment }, unsure, answer };
}

// What the matching of officer corrections (O3) and the judge need to know about an account.
function riskFacts({ account, transfers }, result, edges, now) {
  const at = Date.parse(now);
  const tonight = transfers.filter((t) => t.dir === 'IN' && at - Date.parse(t.at) <= NIGHT_MS);
  const isNewPayer = (t) => t.dealt_before === false
    || (t.other && t.other !== 'CASH' && !transfers.some((e) => e.other === t.other && Date.parse(e.at) < Date.parse(t.at)));
  const arrived = edges.filter((e) => e.to === result.accountId);
  const left = edges.filter((e) => e.from === result.accountId);
  const first = (list) => Math.min(...list.map((e) => Date.parse(e.at)));
  return {
    accountAgeDays: account.opened ? Math.floor((at - Date.parse(account.opened)) / NIGHT_MS) : null,
    simChangedHoursAgo: account.sim_changed ? Math.round((at - Date.parse(account.sim_changed)) / HOUR_MS) : null,
    newPayers: new Set(tonight.filter(isNewPayer).map((t) => t.other ?? t.ref)).size,
    movedOutWithinMinutes: arrived.length && left.length ? Math.round((first(left) - first(arrived)) / 60_000) : null,
    dealtBefore: result.factorsAgainst.some((f) => f.code === 'KNOWN_SENDER'),
    memos: unique(transfers.filter((t) => arrived.some((e) => e.ref === t.ref)).map((t) => t.memo)),
    shop: result.shop,
    involvement: result.involvement,
    factorsFor: signs(result.factorsFor),
    factorsAgainst: signs(result.factorsAgainst),
    regularIncome: result.facts?.regularIncome,
  };
}

const RECENT = 6;

function releaseTarget({ freeze, payment }, answer, { account, transfers }) {
  const weighed = answer?.assessed?.[0];
  return {
    freezeId: freeze.freeze_id,
    accountId: freeze.account_id,
    amount: freeze.amount,
    traceRef: payment?.ref ?? null,
    facts: {
      involvement: weighed?.involvement ?? 'unclear',
      factorsFor: textsOf(weighed?.factorsFor ?? []),
      factorsAgainst: textsOf(weighed?.factorsAgainst ?? []),
      unsureAbout: weighed?.unsureAbout ?? ['The payment could not be compared with earlier ones.'],
      memo: payment?.memo || null,
      regularIncome: weighed?.facts?.regularIncome,
      paidAt: payment?.at ?? null,
      basis: freeze.basis,
      simChangedHoursAgo: account.sim_changed ? Math.round((Date.parse(transfers[0]?.at) - Date.parse(account.sim_changed)) / HOUR_MS) : null,
      // To compare with what somebody tells us who can't show by login that the account is theirs.
      recentTransfers: transfers.slice(0, RECENT).map((t) => `${t.at.slice(0, 16)} ${t.dir} ${t.amount}${t.memo ? ` ${t.memo}` : ''}`),
    },
    kind: freeze.kind ?? null,
    status: freeze.status,
  };
}

// The part of the answer that is saved with the case: no balances, owners or phone numbers.
export function toTrace({ answer, frozen, reported = [] }, records, now) {
  if (!answer) return null;
  const edges = answer.moneyMap?.edges ?? [];
  return {
    methodVersion: answer.methodVersion,
    complete: answer.complete,
    stolen: reported.map((ref) => records.transfers.get(ref)).filter(Boolean)
      .map((t) => ({ ref: t.ref, at: t.at, amount: t.amount, from: t.from_account, to: t.to_account })),
    cashedOut: answer.theft?.cashedOut ?? 0,
    checked: [...records.accounts.keys()],
    accounts: answer.accounts.map((a) => ({
      ...a,
      connected: records.accounts.get(a.accountId)?.account.view === 'FULL',
      type: records.accounts.get(a.accountId)?.account.type ?? null,
      risk: riskFacts(records.accounts.get(a.accountId), a, edges, now),
    })),
    releaseTarget: frozen ? releaseTarget(frozen, answer, records.accounts.get(frozen.freeze.account_id)) : null,
    // What the bank portal draws: every step of the stolen money.
    hops: edges.map(({ ref, from, to, stolenAmount, at }) => ({ ref, from, to, amount: stolenAmount, at })),
  };
}

// ---------- With the case ----------
// Each writer replaces only its own keys, so a trace and a file reading can't overwrite each other.
// savedAt: freezes asked for after this moment are not in the limits yet.
export const saveInvestigation = (caseId, patch, savedAt = null) =>
  query(
    `UPDATE cases SET updated_at = now(), investigation = COALESCE(investigation, '{}') || $2::jsonb
       || CASE WHEN $2::jsonb ? 'trace' THEN jsonb_build_object('savedAt', COALESCE($3::timestamptz, now())) ELSE '{}' END
     WHERE id = $1`,
    [caseId, JSON.stringify(maskPhones({ ...patch, ...(patch.trace && { trail: { hops: patch.trace.hops } }) })), savedAt],
  );

function describe({ stolen, cashedOut, accounts, releaseTarget: target }) {
  if (target) return `${taka(target.amount)} is frozen in ${target.accountId}.`;
  if (!stolen.length) return 'No stolen payment is known yet.';
  const holding = accounts.filter((a) => a.stolenLeft > 0).map((a) => `${taka(a.stolenLeft)} in ${a.accountId}`);
  return [
    `${taka(stolen.reduce((total, t) => total + t.amount, 0))} taken in ${stolen.length === 1 ? '1 payment' : `${stolen.length} payments`}.`,
    holding.length ? `Now: ${holding.join(', ')}.` : 'Nothing is left in the accounts we can see.',
    cashedOut ? `${taka(cashedOut)} was taken out as cash.` : '',
  ].filter(Boolean).join(' ');
}

// The thieves are moving the money on, and some of it can still be saved.
const isOnTheMove = ({ accounts, cashedOut }) =>
  accounts.some((a) => a.stolenLeft > 0) && (cashedOut > 0 || accounts.some((a) => a.trailEnds === 'MOVED_ON'));

// Tells the timeline and the case list what the new trace says, if it says something new.
export async function reportTrace(caseId, trace, before = null) {
  if (!trace) return;
  const now = describe(trace);
  if (before && describe(before) === now) return;
  const banks = await Promise.all(trace.accounts.map((a) => bankOfAccount(a.accountId)));
  const amount = trace.releaseTarget?.amount ?? trace.stolen.reduce((total, t) => total + t.amount, 0);
  await Promise.all([
    addStep(caseId, {
      actor: 'system', title: trace.releaseTarget ? 'Checked the frozen payment' : 'Followed the money', detail: now,
      evidenceIds: trace.releaseTarget ? [trace.releaseTarget.traceRef].filter(Boolean) : trace.stolen.map((t) => t.ref),
      unsure: !trace.complete, data: { methodVersion: trace.methodVersion },
    }),
    updateCase(caseId, {
      amountAtStake: amount || undefined, addBanks: unique(banks), addFlags: isOnTheMove(trace) ? ['urgent'] : [],
    }),
  ]);
}

// Hear about every transfer on the accounts that still hold stolen money. A bank that isn't connected can't tell us.
export async function watchHolders(caseId, trace, now) {
  const holding = (trace?.accounts ?? []).filter((a) => a.connected && a.stolenLeft > 0 && a.shop !== 'yes');
  if (!holding.length) return;
  const { rows } = await query(
    `SELECT request->>'account_id' AS account, count(*)::int AS times,
       bool_or(status = 'rejected' OR result IS NULL OR (result->>'ends_at')::timestamptz > $2::timestamptz) AS watching
     FROM actions WHERE case_id = $1 AND type = 'WATCH_ACCOUNT' GROUP BY 1`,
    [caseId, now],
  );
  await Promise.all(holding.map(async ({ accountId }) => {
    const earlier = rows.find((r) => r.account === accountId);
    if (earlier?.watching) return;
    const action = { type: 'WATCH_ACCOUNT', account_id: accountId, minutes: WATCH_MINUTES };
    await startAction(caseId, action, `watch:${accountId}:${(earlier?.times ?? 0) + 1}`);
  }));
}

// Another case froze money in one of our accounts after our last look, so less may be left for us.
export async function traceIfStale(caseId) {
  const { rows } = await query(
    `SELECT 1 FROM cases c JOIN freezes f ON f.run_pk = c.run_pk AND f.case_id <> c.id
     WHERE c.id = $1 AND f.created_at > (c.investigation->>'savedAt')::timestamptz
       AND c.investigation->'trace'->'accounts' @> jsonb_build_array(jsonb_build_object('accountId', f.account_id)) LIMIT 1`,
    [caseId],
  );
  if (rows[0]) await traceCase(caseId);
}

// Traces a case again. refresh: accounts where something changed. claims: { refs, amounts } the caller told us since.
export const traceCase = (caseId, { refresh = [], claims = null } = {}) =>
  withTraceLock(caseId, async () => {
    const { rows } = await query(
      `SELECT c.kind, c.status, c.investigation, c.run_pk, r.run_id, now() AS read_at
       FROM cases c JOIN runs r ON r.id = c.run_pk WHERE c.id = $1`,
      [caseId],
    );
    const { kind, status, investigation: before, run_pk: runPk, run_id: runId, read_at: readAt } = rows[0];
    if (status !== 'open' || !before) return;

    const records = recordsOfCase.get(caseId) ?? newRecords();
    rememberRecords(caseId, records);
    for (const accountId of refresh) records.accounts.delete(accountId);

    const amounts = unique([...before.claimed.amounts, ...(claims?.amounts ?? [])]);
    const input = { runPk, runId, caseId, own: before.own, amounts, records };
    const facts = kind === 'RELEASE_REQUEST'
      ? await findFrozen(input)
      : await findTheft({ ...input, sure: before.reported, refs: unique([...before.reported, ...(claims?.refs ?? [])]) });
    const now = cityNow(runPk) ?? new Date().toISOString();
    const trace = toTrace(facts, records, now);
    // Without an answer the last trace is still the best we have.
    const patch = { unsure: facts.unsure, ...(trace && { trace }) };
    if (facts.reported?.length) Object.assign(patch, { reported: facts.reported, victimAccount: facts.victimAccount });
    if (claims) patch.claimed = { ...before.claimed, amounts };
    await saveInvestigation(caseId, patch, readAt);
    await reportTrace(caseId, trace, before.trace);
    if (trace) await linkSharedAccounts(caseId);
    await watchHolders(caseId, trace, now);
  });
