// The page of facts that the decision is made from. Built from our database alone, so a restart changes nothing.
import { query } from '../../db.js';
import { addMinutes, cityNow } from '../cityClock.js';
import { ANSWER_WAIT, CaseFile, LATER_WAIT, RENEW_BEFORE_MINUTES } from './types.js';

const ASK_TAKES = 5; // city minutes
const BEFORE_RUN_ENDS = 4; // city minutes, at least
// Real seconds the run-end close needs: the deadline check runs every 10 s and a close takes a few city calls.
// At 1 s per city minute, 4 city minutes were only 4 real seconds and every close reached the city too late (R-7).
const CLOSE_REAL_SECONDS = 20;
const HOLDING = ['REQUESTED', 'STARTING', 'ACTIVE', 'UNDER_REVIEW'];
const POLICE = /police|general diary|\bG\.?D\.?\b|পুলিশ|থানা|জিডি|সাধারণ ডায়েরি/i;

// One round trip for the whole case.
export async function loadCase(caseId) {
  const { rows } = await query(
    `SELECT c.*, r.run_id, r.ends_at, r.seconds_per_minute AS run_seconds_per_minute,
       (SELECT max(e.city_at) FROM events e WHERE e.run_pk = c.run_pk) AS last_event_at,
       (SELECT COALESCE(json_agg(json_build_object(
            'messageId', m.city_message_id, 'bankId', m.bank_id, 'customerId', m.customer_id, 'name', m.customer_name,
            'text', m.text, 'reading', m.reading, 'attachments', m.attachments,
            'accounts', e.payload->'customer'->'accounts') ORDER BY m.id), '[]')
          FROM case_messages m JOIN events e ON e.run_pk = m.run_pk AND e.kind = 'MESSAGE' AND e.payload->>'id' = m.city_message_id
          WHERE m.case_id = c.id) AS messages,
       (SELECT COALESCE(json_agg(e.payload ORDER BY e.n), '[]')
          FROM events e JOIN case_messages m ON m.run_pk = e.run_pk AND m.city_message_id = e.payload->>'message_id'
          WHERE e.run_pk = c.run_pk AND e.kind = 'CALLER_UPDATE' AND m.case_id = c.id) AS updates,
       (SELECT COALESCE(json_agg(json_build_object(
            'key', a.idempotency_key, 'type', a.type, 'request', a.request, 'status', a.status, 'reason', a.reason,
            'result', a.result, 'readyAt', a.ready_at) ORDER BY a.created_at), '[]')
          FROM actions a WHERE a.case_id = c.id) AS actions,
       (SELECT COALESCE(json_agg(json_build_object(
            'freezeId', f.city_freeze_id, 'accountId', f.account_id, 'amount', f.amount, 'kind', f.kind, 'status', f.status,
            'basis', f.basis, 'expiresAt', f.expires_city_at) ORDER BY f.created_at), '[]')
          FROM freezes f WHERE f.case_id = c.id) AS freezes,
       (SELECT COALESCE(json_object_agg(s.account_id, s.amount), '{}') FROM (
          SELECT f.account_id, sum(f.amount)::int AS amount FROM freezes f
          WHERE f.case_id = c.id AND f.status = ANY($2) AND f.created_at > (c.investigation->>'savedAt')::timestamptz
          GROUP BY 1) s) AS frozen_since,
       (SELECT COALESCE(json_agg(json_build_object(
            'caseId', o.id, 'accountId', l.account_id, 'kind', o.kind, 'outcome', o.outcome) ORDER BY o.created_at), '[]')
          FROM case_links l JOIN cases o ON o.id = CASE WHEN l.case_a = c.id THEN l.case_b ELSE l.case_a END
          WHERE c.id IN (l.case_a, l.case_b)) AS links
     FROM cases c JOIN runs r ON r.id = c.run_pk WHERE c.id = $1`,
    [caseId, HOLDING],
  );
  if (!rows[0]) throw new Error(`No case ${caseId}`);
  return rows[0];
}

// Every answer the caller gave: to a question, or sent later.
const answersOf = ({ actions, updates }) => [
  ...actions.filter((a) => a.type === 'ASK_CALLER' && a.result?.status === 'AVAILABLE')
    .map((a) => ({ ...a.result, info: a.request.info, messageId: a.request.message_id ?? null })),
  ...updates.map((u) => ({ ...u, messageId: u.message_id })),
];

// Every PDF of the case, each once, with what the caller sent it for.
export function filesOf(row) {
  const sent = [
    ...row.messages.flatMap((m) => m.attachments.map((file) => ({ ...file, info: null }))),
    ...answersOf(row).flatMap((a) => (a.attachments ?? []).map((file) => ({ ...file, info: a.info }))),
  ];
  return [...new Map(sent.map((file) => [file.id, file])).values()];
}

// A file is a claim. It supports the case only if it names a stolen payment with the right amount.
export function matchesRecords(fields, stolen) {
  const total = stolen.reduce((sum, t) => sum + t.amount, 0);
  return stolen.some((t) => fields.transferRefs.includes(t.ref)
    && (fields.amounts.includes(t.amount) || fields.amounts.includes(total)));
}

function evidenceOf(row, trace) {
  const evidence = new Map();
  const add = (id, kind, { accountId = null, info = null, text = null } = {}) => {
    if (id && !evidence.has(id)) evidence.set(id, { id, kind, accountId, info, text });
  };
  for (const a of trace?.accounts ?? []) for (const ref of a.evidenceIds) add(ref, 'TRACE', { accountId: a.accountId });
  const target = trace?.releaseTarget;
  if (target) add(target.traceRef, 'TRACE', { accountId: target.accountId });
  for (const accountId of trace?.checked ?? []) add(accountId, 'ACCOUNT_CHECK', { accountId });
  // A one-time code proves something only if it is the one that the bank sent.
  const codes = row.actions.filter((a) => a.type === 'SEND_CODE' && a.result?.code).map((a) => String(a.result.code));
  for (const a of answersOf(row)) {
    const isWrong = a.info === 'ONE_TIME_CODE' && !codes.some((code) => a.text?.includes(code));
    add(a.evidence_id, 'STATEMENT', { info: isWrong ? 'OTHER_CODE' : a.info, text: a.text ?? null });
  }
  for (const file of filesOf(row)) {
    const read = row.investigation?.files?.[file.id];
    const isReport = read && (file.info === 'POLICE_REPORT' || POLICE.test(read.text))
      && matchesRecords(read.fields, trace?.stolen ?? []);
    add(file.id, isReport ? 'POLICE_REPORT' : 'FILE', { info: file.info, text: read?.text ?? null });
  }
  for (const a of row.actions.filter((x) => x.type === 'ESCALATE' && x.result?.status === 'APPROVED')) {
    add(a.result.evidence_id, 'APPROVAL', { accountId: a.request.account_id });
  }
  return [...evidence.values()];
}

function askedOf({ actions, updates }, now) {
  return actions.filter((a) => a.type === 'ASK_CALLER' && a.status !== 'rejected').map(({ request, result, readyAt }) => {
    const messageId = request.message_id ?? null;
    const cameLater = updates.some((u) => u.info === request.info && (!messageId || u.message_id === messageId));
    return {
      info: request.info,
      messageId,
      status: cameLater ? 'AVAILABLE' : (result?.status ?? 'WAITING'),
      since: readyAt ? addMinutes(readyAt, -ASK_TAKES) : now,
    };
  });
}

// Our own freezes, and the one that a caller wants lifted, which was there before this case.
function freezesOf({ freezes, actions }, target) {
  if (!target || freezes.some((f) => f.freezeId === target.freezeId)) return freezes;
  const lifted = actions.some((a) => a.type === 'RELEASE_FREEZE' && a.request.freeze_id === target.freezeId && a.status === 'done');
  const { freezeId, accountId, amount, kind, status, facts } = target;
  return [...freezes, { freezeId, accountId, amount, kind, status: lifted ? 'RELEASED' : status, basis: facts.basis ?? null, expiresAt: null }];
}

function deadlinesOf({ ends_at: endsAt, run_seconds_per_minute: spm }, asked, freezes, now) {
  const beforeEnd = Math.max(BEFORE_RUN_ENDS, Math.ceil(CLOSE_REAL_SECONDS / (spm || 9)));
  const all = [
    ...asked.filter((a) => a.status === 'WAITING').map((a) => ['ANSWER', addMinutes(a.since, ANSWER_WAIT)]),
    ...asked.filter((a) => a.status === 'LATER').map((a) => ['ANSWER', addMinutes(a.since, LATER_WAIT)]),
    ...freezes.filter((f) => f.kind === 'TEMPORARY' && f.status === 'ACTIVE' && f.expiresAt)
      .map((f) => ['FREEZE_ENDS', addMinutes(f.expiresAt, -RENEW_BEFORE_MINUTES)]),
    ...(endsAt ? [['RUN_ENDS', addMinutes(endsAt, -beforeEnd)]] : []),
  ];
  return all.map(([kind, at]) => ({ kind, at, passed: Date.parse(at) <= Date.parse(now) }));
}

export function toCaseFile(row) {
  const { investigation } = row;
  const trace = investigation?.trace ?? null;
  const own = investigation?.own ?? [];
  const now = cityNow(row.run_pk) ?? row.last_event_at;
  const stolen = trace?.stolen ?? [];
  const asked = askedOf(row, now);
  const freezes = freezesOf(row, trace?.releaseTarget);
  // The account in question: where the money was taken, or where it is frozen.
  const account = trace?.releaseTarget?.accountId ?? investigation?.victimAccount ?? null;
  const callers = row.messages.filter((m) => m.reading).map(({ attachments, accounts, ...m }) => ({
    ...m, accounts: accounts ?? [], ownsAccount: (accounts ?? []).includes(account),
  }));
  return CaseFile.parse({
    caseId: row.id,
    runPk: row.run_pk,
    runId: row.run_id,
    cityCaseId: row.city_case_id,
    closed: row.status === 'closed',
    now,
    runEndsAt: row.ends_at,
    kind: row.kind ?? 'UNKNOWN',
    duplicateOf: investigation?.duplicateOf ?? null,
    traced: Boolean(trace),
    callers,
    victim: {
      name: callers.find((c) => c.ownsAccount)?.name ?? investigation?.claimed?.victimName ?? null,
      accountId: account ?? own[0] ?? null,
    },
    stolenTransfers: stolen,
    stolenTotal: stolen.reduce((sum, t) => sum + t.amount, 0),
    holders: (trace?.accounts ?? []).map((a) => ({
      ...a,
      bankId: a.bankId ?? 'UNKNOWN',
      stolenArrived: a.received,
      stillHere: a.stolenLeft,
      // Freezes asked for after the trace count too, or one sum could be frozen twice while an answer is on its way.
      freezeLimit: Math.max(0, a.freezeLimit - (row.frozen_since[a.accountId] ?? 0)),
      traceRefs: a.evidenceIds,
      checked: trace.checked.includes(a.accountId),
    })),
    cashedOut: trace?.cashedOut ?? 0,
    releaseTarget: trace?.releaseTarget ?? null,
    evidence: evidenceOf(row, trace),
    asked,
    actions: row.actions.map(({ result, readyAt, ...a }) => ({ ...a, key: a.key.slice(row.id.length + 1) })),
    freezes,
    linkedCases: row.links,
    corrections: [], // filled in by the decision step, which knows what it is about to decide
    deadlines: deadlinesOf(row, asked, freezes, now),
    unsureAbout: [
      ...(investigation?.unsure ?? []),
      ...(trace && !trace.complete ? ['The money trail is longer than we followed.'] : []),
    ],
    costUsd: Number(row.cost_usd),
  });
}

export const buildCaseFile = async (caseId) => toCaseFile(await loadCase(caseId));
