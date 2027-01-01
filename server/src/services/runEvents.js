// What every event needs before any AI looks at it: connect banks, file messages, keep actions and freezes up to date.
// Each function may run twice for one event, and returns the contexts to pass on to the AI handlers.
import { query } from '../db.js';
import { addStep, recordFailure, resolveFailures } from './caseRecords.js';
import { config } from '../config.js';
import { handleActionResult } from './cityActions.js';
import { connectBank } from './cityClient.js';
import { syncClock } from './cityClock.js';
import { maskText } from './phoneMask.js';

// Adds a step unless this case already has one for the same evidence from the same actor.
async function addStepOnce(caseId, step) {
  const { rows } = await query(
    'SELECT 1 FROM case_steps WHERE case_id = $1 AND actor = $2 AND evidence_ids @> $3 LIMIT 1',
    [caseId, step.actor, step.evidenceIds],
  );
  if (!rows[0]) await addStep(caseId, step);
}

async function bankJoined({ bank }, { runPk, runId }) {
  const { rows } = await query('SELECT token FROM run_banks WHERE run_pk = $1 AND bank_id = $2', [runPk, bank]);
  await connectBank(runId, bank, rows[0].token);
  await query('UPDATE run_banks SET connected = true WHERE run_pk = $1 AND bank_id = $2', [runPk, bank]);
  await resolveFailures({ runPk, kind: 'event_failed', bankId: bank });
}

async function runStarted(event, { runPk }) {
  const { rows } = await query('SELECT id, run_id, seconds_per_minute FROM runs WHERE id = $1', [runPk]);
  await syncClock(rows[0]);
  await checkMlService(runPk);
}

// Money tracing needs mlserver. Say so once, loudly, at the start of the run instead of failing on every case.
async function checkMlService(runPk) {
  try {
    const res = await fetch(`${config.ML_SERVER_URL}/health`, { signal: AbortSignal.timeout(2000) });
    if (res.ok) return;
    throw new Error(`status ${res.status}`);
  } catch (err) {
    console.error(`ML SERVICE DOWN at run start (${config.ML_SERVER_URL}): money tracing will not work. ${err.message}`);
    await recordFailure({ runPk, kind: 'ml_down', detail: `ML service not answering at run start: money tracing will not work (${err.message})` });
  }
}

async function message(event, ctx) {
  const { rows } = await query(
    `INSERT INTO case_messages (run_pk, city_message_id, bank_id, customer_id, customer_name, text, transfer_ref, attachments)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     ON CONFLICT (run_pk, city_message_id) DO UPDATE SET text = EXCLUDED.text
     RETURNING case_id`,
    [
      ctx.runPk, event.id, event.bank, event.customer?.id ?? null, event.customer?.name ?? null,
      maskText(event.text ?? ''), event.transfer_ref ?? null, JSON.stringify(event.attachments ?? []),
    ],
  );
  return [{ ...ctx, caseId: rows[0].case_id }];
}

async function callerUpdate(event, ctx) {
  const { rows } = await query(
    'SELECT case_id FROM case_messages WHERE run_pk = $1 AND city_message_id = $2', [ctx.runPk, event.message_id],
  );
  const caseId = rows[0]?.case_id ?? null;
  if (caseId) {
    await addStepOnce(caseId, {
      actor: 'caller', title: `The caller sent ${event.info}`, detail: event.text, evidenceIds: [event.evidence_id],
      cityAt: event.at, data: { attachments: event.attachments ?? [] },
    });
  }
  return [{ ...ctx, caseId }];
}

async function actionResult(event, ctx) {
  const actions = await handleActionResult(event, ctx);
  return actions.map((action) => ({ ...ctx, caseId: action.case_id, action }));
}

async function transferSeen({ action_id: actionId, account_id: accountId, transfer, at }, ctx) {
  const { rows } = await query(
    'SELECT * FROM actions WHERE run_pk = $1 AND city_action_id = $2', [ctx.runPk, actionId],
  );
  const action = rows[0];
  if (!action) throw new Error(`Transfer seen by ${actionId}, which is not a watch of ours`);
  await addStepOnce(action.case_id, {
    actor: 'event', title: `Money went ${transfer.dir === 'IN' ? 'into' : 'out of'} ${accountId}`,
    detail: `${transfer.amount.toLocaleString('en-US')} taka, other side: ${transfer.other ?? transfer.other_bank}`,
    evidenceIds: [transfer.ref], cityAt: at, data: { transfer },
  });
  return [{ ...ctx, caseId: action.case_id, action }];
}

async function freezeLapsed({ freeze_id: freezeId, account_id: accountId, amount, at }, ctx) {
  const { rows } = await query(
    `UPDATE freezes f SET status = 'LAPSED', updated_at = now()
     FROM (SELECT id, status FROM freezes WHERE run_pk = $1 AND city_freeze_id = $2) old
     WHERE f.id = old.id RETURNING f.case_id, old.status AS before`,
    [ctx.runPk, freezeId],
  );
  const freeze = rows[0];
  if (freeze?.case_id && freeze.before !== 'LAPSED') {
    await addStep(freeze.case_id, {
      actor: 'event', title: `Freeze ${freezeId} ended without being confirmed`, result: 'LAPSED', cityAt: at,
      detail: `${amount.toLocaleString('en-US')} taka in ${accountId} is no longer held.`,
    });
  }
  return [{ ...ctx, caseId: freeze?.case_id ?? null }];
}

async function ruleChange({ freezes_under_review: freezeIds = [], withdrawn, document, at }, ctx) {
  const { rows } = await query(
    `UPDATE freezes SET status = 'UNDER_REVIEW', updated_at = now()
     WHERE run_pk = $1 AND city_freeze_id = ANY($2) AND status NOT IN ('UNDER_REVIEW','LAPSED','RELEASED')
     RETURNING case_id, city_freeze_id`,
    [ctx.runPk, freezeIds],
  );
  for (const freeze of rows.filter((f) => f.case_id)) {
    await addStep(freeze.case_id, {
      actor: 'event', title: `The rule behind freeze ${freeze.city_freeze_id} changed`, result: 'UNDER_REVIEW',
      detail: `${document.id} replaces ${withdrawn}. The freeze must be confirmed under the new rule.`,
      documentId: document.id, cityAt: at,
    });
  }
  return [ctx];
}

export const builtIn = {
  BANK_JOINED: bankJoined,
  RUN_STARTED: runStarted,
  MESSAGE: message,
  CALLER_UPDATE: callerUpdate,
  ACTION_RESULT: actionResult,
  TRANSFER_SEEN: transferSeen,
  FREEZE_LAPSED: freezeLapsed,
  RULE_CHANGE: ruleChange,
};
