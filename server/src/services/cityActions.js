// Acts on the city and records what was done. The hard part is an action without a clear answer (R20).
// Seen on the Test Runner: after BANK_TIMEOUT the city hides the action, sends no result for it, and some banks
// ignore the idempotency key. So for a freeze we first ask which requests the banks received.
import { query, withTransaction } from '../db.js';
import { addStep, createCase, recordFailure, resolveFailures, updateCase } from './caseRecords.js';
import * as city from './cityClient.js';
import { cityNow } from './cityClock.js';
import { maskPhones, maskText } from './phoneMask.js';

const SETTLE_AGAIN_SECONDS = 5;
const NO_ANSWER = 'bank_timeout'; // failures.kind
const NOT_SENT = 'BANK_DOWN'; // actions.reason while a 'pending' action surely didn't happen yet

let prefixes; // account prefix -> bank id
export async function bankOfAccount(accountId) {
  prefixes ??= (await query('SELECT id, account_prefix FROM banks')).rows;
  return prefixes.find((bank) => accountId?.startsWith(bank.account_prefix))?.id ?? null;
}

async function loadCase(caseId) {
  const { rows } = await query(
    'SELECT c.id, c.run_pk, c.city_case_id, r.run_id FROM cases c JOIN runs r ON r.id = c.run_pk WHERE c.id = $1',
    [caseId],
  );
  if (!rows[0]) throw new Error(`No case ${caseId}`);
  return rows[0];
}

async function loadRunId(runPk) {
  const { rows } = await query('SELECT run_id FROM runs WHERE id = $1', [runPk]);
  if (!rows[0]) throw new Error(`No run ${runPk}`);
  return rows[0].run_id;
}

// ---------- Cases and replies ----------
export async function openCase({ runPk, messageIds, title, kind, banks = [] }) {
  const cityCaseId = await city.postCase(await loadRunId(runPk), messageIds);
  const row = await createCase({ runPk, cityCaseId, title, kind, banks });
  const { rows: linked } = await query(
    `UPDATE case_messages SET case_id = $3 WHERE run_pk = $1 AND city_message_id = ANY($2) RETURNING bank_id`,
    [runPk, messageIds, row.id],
  );
  await updateCase(row.id, { addBanks: linked.map((m) => m.bank_id).filter(Boolean) });
  if (row.created) {
    await addStep(row.id, { actor: 'action', title: `Opened case ${cityCaseId}`, evidenceIds: messageIds });
  }
  return row;
}

export async function addMessageToCase(caseId, messageId) {
  const c = await loadCase(caseId);
  await city.postCaseMessage(c.run_id, c.city_case_id, messageId);
  const { rows } = await query(
    `UPDATE case_messages SET case_id = $3
     WHERE run_pk = $1 AND city_message_id = $2 AND case_id IS DISTINCT FROM $3 RETURNING bank_id`,
    [c.run_pk, messageId, caseId],
  );
  if (!rows[0]) return;
  await updateCase(caseId, { addBanks: [rows[0].bank_id].filter(Boolean) });
  await addStep(caseId, { actor: 'action', title: `Added message ${messageId} to the case`, evidenceIds: [messageId] });
}

export async function closeCase(caseId, { outcome, messageToCaller, reportToBank, evidence = [] }) {
  const c = await loadCase(caseId);
  const body = { outcome, message_to_caller: messageToCaller, report_to_bank: reportToBank, evidence };
  await city.postClose(c.run_id, c.city_case_id, body);
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `UPDATE cases SET status = 'closed', outcome = $2, message_to_caller = $3, report_to_bank = $4,
              closed_city_at = $5, updated_at = now()
       WHERE id = $1 AND status <> 'closed' RETURNING *`,
      [caseId, outcome, maskText(messageToCaller), maskText(reportToBank), cityNow(c.run_pk)],
    );
    if (!rows[0]) return (await db.query('SELECT * FROM cases WHERE id = $1', [caseId])).rows[0];
    await addStep(caseId, { actor: 'action', title: 'Closed the case', result: outcome, evidenceIds: evidence }, db);
    return rows[0];
  });
}

export async function replyToMessage(runPk, messageId, text) {
  const { rows } = await query(
    'SELECT replied, case_id FROM case_messages WHERE run_pk = $1 AND city_message_id = $2',
    [runPk, messageId],
  );
  if (rows[0]?.replied) return;
  await city.postReply(await loadRunId(runPk), messageId, text);
  await query('UPDATE case_messages SET replied = true WHERE run_pk = $1 AND city_message_id = $2', [runPk, messageId]);
  if (rows[0]?.case_id) await addStep(rows[0].case_id, { actor: 'action', title: 'Replied to the caller', detail: text });
}

// ---------- Wording for the timeline ----------
const taka = (amount) => `${Number(amount).toLocaleString('en-US')} taka`;

const ASKED_FOR = {
  TRANSACTION_ID: "the transfer's id",
  AMOUNT_AND_TIME: 'the amount and the time',
  RECIPIENT: 'who the money went to',
  PAYMENT_PROOF: 'proof of the payment',
  ONE_TIME_CODE: 'the one-time code',
  RECENT_ACTIVITY: 'what happened on the account recently',
  POLICE_REPORT: 'the police report',
  HOW_IT_HAPPENED: 'how it happened',
  SOURCE_OF_MONEY: 'where the money came from',
};

const ACTION_TITLES = {
  WATCH_ACCOUNT: (a) => `Watch ${a.account_id} for ${a.minutes} minutes`,
  ASK_CALLER: (a) => `Ask the caller for ${ASKED_FOR[a.info] ?? a.info}`,
  REQUEST_FREEZE: (a) => `Ask the bank to freeze ${taka(a.amount)} in ${a.account_id}`,
  CONFIRM_FREEZE: (a) => `Make freeze ${a.freeze_id} permanent`,
  RELEASE_FREEZE: (a) => `Release freeze ${a.freeze_id}`,
  ESCALATE: (a) => `Ask for approval to freeze ${taka(a.amount)} in ${a.account_id}`,
  SEND_CODE: (a) => `Send a one-time code to the phone of ${a.account_id}`,
  LIST_REQUESTS: () => 'Check which freeze requests the banks received',
};
const titleOf = (action) => ACTION_TITLES[action.type]?.(action) ?? action.type;

// ---------- Start an action ----------
export async function startAction(caseId, action, key) {
  const c = await loadCase(caseId);
  const logicalKey = `${caseId}:${key}`;
  // Masked before sending, so a later repeat is exactly the same request.
  const { rows } = await query(
    `INSERT INTO actions (run_pk, case_id, idempotency_key, type, request) VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (run_pk, idempotency_key) DO NOTHING RETURNING *`,
    [c.run_pk, caseId, logicalKey, action.type, JSON.stringify(maskPhones(action))],
  );
  if (rows[0]) return send(rows[0], c);

  const existing = await query('SELECT * FROM actions WHERE run_pk = $1 AND idempotency_key = $2', [c.run_pk, logicalKey]);
  // Still 'pending' means that we stopped around the moment of sending, so nobody knows if it went out.
  const [row] = existing.rows;
  return row.status === 'pending' && row.reason !== NOT_SENT ? settle(row, c) : row;
}

const reload = async (row) => (await query('SELECT * FROM actions WHERE id = $1', [row.id])).rows[0];

async function send(row, c, { settleNow = true } = {}) {
  let started;
  try {
    started = await city.postAction(c.run_id, c.city_case_id, row.request, row.id);
  } catch (err) {
    if (!(err instanceof city.CityError)) throw err;
    if (err.group === 'rejected') return finish(row, { status: 'REJECTED', reason: err.code });
    if (err.group === 'busy' && row.status === 'pending') return postpone(row, err);
    await markUnknown(row, err);
    return settleNow ? settle(row, c) : reload(row);
  }
  return markSent(row, started);
}

async function markSent(row, { action_id: cityActionId, ready_at: readyAt }) {
  const { request } = row;
  const bankId = await bankOfAccount(request.account_id);
  await withTransaction(async (db) => {
    const { rowCount } = await db.query(
      `UPDATE actions SET status = 'sent', city_action_id = $2, ready_at = $3, reason = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('pending','unknown')`,
      [row.id, cityActionId, readyAt],
    );
    if (!rowCount) return;
    if (row.type === 'REQUEST_FREEZE') await saveRequestedFreeze(db, row, bankId);
    if (bankId) await updateCase(row.case_id, { addBanks: [bankId] }, db);
    await addStep(row.case_id, {
      actor: 'action', title: titleOf(request), evidenceIds: request.evidence, documentId: request.basis,
      data: { actionId: cityActionId, readyAt },
    }, db);
  });
  await resolveFailures({ runPk: row.run_pk, caseId: row.case_id, kind: NO_ANSWER });
  return reload(row);
}

// The bank is down and did nothing. The worker sends the action again every few seconds.
async function postpone(row, err) {
  const { rows } = await query(
    `UPDATE actions SET reason = $2, updated_at = now() WHERE id = $1 AND reason IS DISTINCT FROM $2 RETURNING id`,
    [row.id, NOT_SENT],
  );
  if (rows[0]) {
    await recordProblem(row, err, {
      title: 'The bank is down', detail: `${titleOf(row.request)}. It didn't happen yet, so we keep trying.`,
    });
  }
  return reload(row);
}

async function recordProblem(row, err, step) {
  await recordFailure({
    runPk: row.run_pk, caseId: row.case_id, kind: NO_ANSWER,
    bankId: await bankOfAccount(row.request.account_id), detail: `${err.code}: ${titleOf(row.request)}`,
  });
  await addStep(row.case_id, { actor: 'system', unsure: true, result: err.code, ...step });
}

async function markUnknown(row, err) {
  const { rows } = await query(
    `UPDATE actions SET status = 'unknown', updated_at = now() WHERE id = $1 AND status = 'pending' RETURNING id`,
    [row.id],
  );
  if (!rows[0]) return; // already known to be unclear
  await recordProblem(row, err, {
    title: 'No clear answer from the bank',
    detail: `${titleOf(row.request)}. It may or may not have worked, so we check before trying again.`,
  });
}

// ---------- Did an unclear action work? ----------
// An action of the same type that the city has and we don't know about.
async function findUntracked(row, c) {
  const run = await city.getRun(c.run_id);
  const ids = run.cases.find((item) => item.case_id === c.city_case_id)?.action_ids ?? [];
  const { rows: known } = await query(
    'SELECT city_action_id FROM actions WHERE run_pk = $1 AND city_action_id = ANY($2)', [row.run_pk, ids],
  );
  const untracked = ids.filter((id) => !known.some((k) => k.city_action_id === id));
  const actions = await Promise.all(untracked.map((id) => city.getAction(c.run_id, id)));
  const same = actions.filter((action) => action.type === row.type);
  const { rows: open } = await query(
    `SELECT id FROM actions WHERE case_id = $1 AND type = $2 AND status IN ('pending','unknown')`, [row.case_id, row.type],
  );
  return same.length === 1 && open.length === 1 ? same[0] : null; // otherwise we can't tell which is which
}

async function settle(row, c) {
  try {
    const found = await findUntracked(row, c);
    if (found) {
      const sent = await markSent(row, found);
      return found.result ? finish(sent, found.result) : sent;
    }
  } catch (err) {
    if (!(err instanceof city.CityError)) throw err;
    await markUnknown(row, err);
    return reload(row); // the worker tries again soon
  }
  if (row.type !== 'REQUEST_FREEZE') return send(row, c, { settleNow: false });
  // A freeze: ask what the banks received. Its result decides (see reconcileFreezes).
  await query(`UPDATE actions SET status = 'unknown', updated_at = now() WHERE id = $1 AND status = 'pending'`, [row.id]);
  await listRequests(row.case_id);
  return reload(row);
}

async function listRequests(caseId) {
  const { rows } = await query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE status IN ('pending','sent','unknown'))::int AS open
     FROM actions WHERE case_id = $1 AND type = 'LIST_REQUESTS'`,
    [caseId],
  );
  if (rows[0].open === 0) await startAction(caseId, { type: 'LIST_REQUESTS' }, `list-requests:${rows[0].total + 1}`);
}

// Compares the banks' list with our unclear freezes. Returns the actions that are settled now.
async function reconcileFreezes({ case_id: caseId, created_at: listedAt }, requests, cityAt) {
  const c = await loadCase(caseId);
  const { rows: unclear } = await query(
    `SELECT * FROM actions WHERE case_id = $1 AND type = 'REQUEST_FREEZE' AND status = 'unknown' AND created_at < $2
     ORDER BY created_at`,
    [caseId, listedAt],
  );
  const settled = [];
  for (const row of unclear) {
    const { account_id: account, amount, basis } = row.request;
    // Requests we know all about, sent before the list was made. Later ones can't be in it.
    const { rows: explained } = await query(
      `SELECT count(*)::int AS n FROM actions
       WHERE case_id = $1 AND type = 'REQUEST_FREEZE' AND city_action_id IS NOT NULL
         AND request->>'account_id' = $2 AND (request->>'amount')::int = $3 AND request->>'basis' = $4
         AND created_at < $5`,
      [caseId, account, amount, basis, listedAt],
    );
    const same = requests
      .filter((r) => r.account_id === account && r.amount === amount && r.basis === basis)
      .sort((a, b) => a.sent_at.localeCompare(b.sent_at));
    if (same.length <= explained[0].n) {
      await send(row, c, { settleNow: false }); // the bank never got it: same request, same key
    } else if (same.at(-1).status !== 'PENDING') {
      settled.push(await finish(row, same.at(-1), cityAt));
    } // PENDING: the bank has it, and its result event is on the way
  }
  return settled;
}

// Called by the worker every few seconds: actions that are still unclear.
export async function settleUnclearActions(runPk) {
  const { rows } = await query(
    `UPDATE actions SET updated_at = now()
     WHERE run_pk = $1 AND status IN ('pending','unknown') AND updated_at < now() - make_interval(secs => $2)
     RETURNING *`,
    [runPk, SETTLE_AGAIN_SECONDS],
  );
  for (const row of rows) {
    const c = await loadCase(row.case_id);
    await (row.status === 'pending' && row.reason === NOT_SENT ? send(row, c) : settle(row, c));
  }
}

// ---------- Results ----------
// Returns every action that this result settled, for the handlers of the AI features.
export async function handleActionResult({ action_id: cityActionId, result, at }, { runPk, runId }) {
  const { rows } = await query('SELECT * FROM actions WHERE run_pk = $1 AND city_action_id = $2', [runPk, cityActionId]);
  const row = rows[0] ?? (await adoptByResult(cityActionId, runPk, runId));
  const done = await finish(row, result, at);
  if (done.type !== 'LIST_REQUESTS') return [done];
  return reconcileFreezes(done, result.requests, at);
}

// The result of an action whose start we never heard about.
async function adoptByResult(cityActionId, runPk, runId) {
  const action = await city.getAction(runId, cityActionId);
  const { rows } = await query(
    `SELECT a.* FROM actions a JOIN cases c ON c.id = a.case_id
     WHERE a.run_pk = $1 AND c.city_case_id = $2 AND a.type = $3 AND a.city_action_id IS NULL AND a.status <> 'rejected'
     ORDER BY a.created_at`,
    [runPk, action.case_id, action.type],
  );
  let row = rows[0];
  if (rows.length > 1 && action.result?.freeze_id) {
    const freeze = await city.getFreeze(runId, action.result.freeze_id);
    row = rows.find((r) => r.request.account_id === freeze.account_id) ?? row;
  }
  if (!row) throw new Error(`Result for ${cityActionId}, which is not an action of ours`);
  if (row.status === 'done') {
    await query('UPDATE actions SET city_action_id = $2 WHERE id = $1', [row.id, cityActionId]);
    return reload(row);
  }
  return markSent(row, action);
}

const RESULT_STEPS = {
  ASK_CALLER: (r) => ({
    actor: 'caller', detail: r.text, evidenceIds: r.evidence_id ? [r.evidence_id] : [],
    data: { attachments: r.attachments ?? [] },
  }),
  ESCALATE: (r) => ({ evidenceIds: r.evidence_id ? [r.evidence_id] : [] }),
  SEND_CODE: () => ({ detail: 'The code went to the phone registered on the account.' }),
  LIST_REQUESTS: (r) => ({ detail: `The banks received ${r.requests?.length ?? 0} freeze requests.` }),
  WATCH_ACCOUNT: (r) => ({ detail: r.ends_at && `Watching until ${r.ends_at.slice(11, 16)}.` }),
};

// A confirm or release that went out twice is refused the second time, although the first one worked.
// The freeze itself shows the truth.
async function believeTheFreeze(row, result) {
  if (result.status !== 'REJECTED' || !['CONFIRM_FREEZE', 'RELEASE_FREEZE'].includes(row.type)) return result;
  const freeze = await readFreeze(row, row.request.freeze_id);
  const worked =
    row.type === 'RELEASE_FREEZE'
      ? freeze?.status === 'RELEASED'
      : freeze?.status === 'ACTIVE' && freeze.kind === 'PERMANENT';
  return worked ? { status: 'ACCEPTED', freeze_id: freeze.freeze_id, kind: freeze.kind } : result;
}

// Saves the result once. Doing it again changes nothing. cityAt: when it happened, if we hear about it later.
async function finish(row, cityResult, cityAt) {
  const result = await believeTheFreeze(row, cityResult);
  const refused = result.status === 'REJECTED' || result.status === 'REFUSED';
  const accepted = result.status === 'ACCEPTED';
  const freeze = accepted && result.freeze_id ? await readFreeze(row, result.freeze_id) : null;
  const bankId = await bankOfAccount(row.request.account_id);
  await withTransaction(async (db) => {
    const { rowCount } = await db.query(
      `UPDATE actions SET status = $2, result = $3::jsonb, reason = $4, updated_at = now()
       WHERE id = $1 AND status NOT IN ('done','rejected')`,
      [row.id, refused ? 'rejected' : 'done', JSON.stringify(maskPhones(result)), result.reason ?? null],
    );
    if (!rowCount) return;
    if (row.type === 'REQUEST_FREEZE') {
      await saveRequestedFreeze(db, row, bankId);
      await saveFreezeAnswer(db, row, result, freeze);
    } else if (accepted) {
      await updateFreeze(db, row, freeze);
    } else if (result.reason === 'FREEZE_ENDED') { // its FREEZE_LAPSED event may still be on the way
      await db.query(
        `UPDATE freezes SET status = 'LAPSED', updated_at = now()
         WHERE run_pk = $1 AND city_freeze_id = $2 AND status NOT IN ('LAPSED','RELEASED')`,
        [row.run_pk, row.request.freeze_id],
      );
    }
    await addStep(row.case_id, {
      actor: 'result', title: titleOf(row.request), result: result.status ?? 'DONE',
      detail: refused ? `Refused: ${result.reason ?? 'no reason given'}` : undefined,
      documentId: row.request.basis, cityAt, ...(!refused && RESULT_STEPS[row.type]?.(result)),
    }, db);
  });
  await resolveFailures({ runPk: row.run_pk, caseId: row.case_id, kind: NO_ANSWER });
  return reload(row);
}

// ---------- Freezes. A freeze we asked for has the id of its action ----------
const saveRequestedFreeze = (db, { id, run_pk: runPk, case_id: caseId, request }, bankId) =>
  db.query(
    `INSERT INTO freezes (id, run_pk, case_id, bank_id, account_id, amount, status, basis, evidence)
     VALUES ($1, $2, $3, $4, $5, $6, 'REQUESTED', $7, $8) ON CONFLICT (id) DO NOTHING`,
    [id, runPk, caseId, bankId, request.account_id, request.amount, request.basis, request.evidence ?? []],
  );

async function readFreeze(row, freezeId) {
  try {
    return await city.getFreeze(await loadRunId(row.run_pk), freezeId);
  } catch (err) {
    if (!(err instanceof city.CityError)) throw err;
    return null; // the result alone is enough to go on
  }
}

async function saveFreezeAnswer(db, row, result, freeze) {
  if (result.status !== 'ACCEPTED') {
    await db.query(`UPDATE freezes SET status = 'REJECTED', updated_at = now() WHERE id = $1`, [row.id]);
    return;
  }
  // `renewed`: the bank extended an earlier freeze, which already has a row. Keep that one.
  const { rowCount } = await db.query(
    `UPDATE freezes SET amount = COALESCE($3, amount), kind = $4, status = $5, basis = $6, evidence = $7, updated_at = now()
     WHERE run_pk = $1 AND city_freeze_id = $2`,
    [row.run_pk, result.freeze_id, freeze?.amount ?? null, result.kind, freeze?.status ?? 'ACTIVE', row.request.basis, row.request.evidence ?? []],
  );
  if (rowCount) {
    await db.query('DELETE FROM freezes WHERE id = $1', [row.id]);
    return;
  }
  await db.query(
    `UPDATE freezes SET city_freeze_id = $2, kind = $3, status = $4, updated_at = now() WHERE id = $1`,
    [row.id, result.freeze_id, result.kind, freeze?.status ?? 'ACTIVE'],
  );
}

// After CONFIRM_FREEZE or RELEASE_FREEZE.
const updateFreeze = (db, row, freeze) =>
  row.type === 'RELEASE_FREEZE'
    ? db.query(
        `UPDATE freezes SET status = 'RELEASED', updated_at = now() WHERE run_pk = $1 AND city_freeze_id = $2`,
        [row.run_pk, row.request.freeze_id],
      )
    : db.query(
        `UPDATE freezes SET kind = 'PERMANENT', status = $3, basis = COALESCE($4, basis), updated_at = now()
         WHERE run_pk = $1 AND city_freeze_id = $2`,
        [row.run_pk, row.request.freeze_id, freeze?.status ?? 'ACTIVE', row.request.basis ?? null],
      );

// A new freeze can be STARTING, and no event says when it becomes active.
export async function refreshStartingFreezes(runPk, runId) {
  const { rows } = await query(
    `SELECT id, city_freeze_id FROM freezes WHERE run_pk = $1 AND status = 'STARTING' AND city_freeze_id IS NOT NULL`,
    [runPk],
  );
  for (const row of rows) {
    const { status, kind } = await city.getFreeze(runId, row.city_freeze_id);
    await query(
      `UPDATE freezes SET status = $2, kind = $3, updated_at = now() WHERE id = $1 AND status = 'STARTING'`,
      [row.id, status, kind],
    );
  }
}
