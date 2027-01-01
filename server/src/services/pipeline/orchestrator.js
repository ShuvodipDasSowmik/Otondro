// PART B (decision + action): one step of a case: buildCaseFile (A) → decide → checkPlan → executePlan (B).
// One step per case at a time; a burst of events leads to one more step, not many.
import { query } from '../../db.js';
import { addStep, recordFailure } from '../caseRecords.js';
import { bankOfAccount } from '../cityActions.js';
import { checkPlan, executePlan, noteFreezeAccepted } from './actions.js';
import { buildCaseFile } from './caseFile.js';
import { decide } from './decide.js';
import { coalesce } from './locks.js';
import { getRuleSheet } from './ruleSheet.js';
import { traceIfStale } from './traceMoney.js';
import { Plan } from './types.js';

async function loadSheets(file) {
  const accounts = [file.releaseTarget?.accountId, ...file.freezes.map((f) => f.accountId)].filter(Boolean);
  const banks = new Set([...file.holders.map((h) => h.bankId), ...(await Promise.all(accounts.map(bankOfAccount)))]);
  banks.delete(null);
  return Object.fromEntries(await Promise.all([...banks].map(async (bank) => [bank, await getRuleSheet(bank, file.runPk)])));
}

const runEnding = (file) => file.deadlines.some((d) => d.kind === 'RUN_ENDS' && d.passed);

async function step(caseId) {
  let file = await buildCaseFile(caseId);
  // At the end of a run the close must reach the city in time: no new tracing first.
  if (!runEnding(file)) {
    await traceIfStale(caseId);
    file = await buildCaseFile(caseId);
  }
  const sheets = await loadSheets(file);
  await noteFreezeAccepted(file, sheets);
  const plan = Plan.parse(await decide(file, { sheets }));
  const checked = checkPlan(file, plan, sheets);
  await executePlan(file, checked.plan, checked.blocked);
}

// Saved so that the timeline and the failure list show it. Saving must not hide the real error.
async function recordProblem(caseId, runPk, err) {
  try {
    const detail = `${err.code ?? err.name}: ${err.message}`.slice(0, 500);
    await recordFailure({ runPk, caseId, kind: 'pipeline_error', detail });
    await addStep(caseId, { actor: 'system', title: 'A step of the case failed', detail, unsure: true });
  } catch (dbErr) {
    console.error('could not record a pipeline failure:', dbErr.message);
  }
}

const failing = new Set(); // cases whose last step failed
export const needsRetry = (caseId) => failing.has(caseId);

/** Not re-entrant: never await it from inside a step of the same case. */
export function advanceCase(caseId, { trigger } = {}) {
  return coalesce(caseId, async () => {
    const { rows } = await query(
      `SELECT run_pk, status, EXISTS (SELECT 1 FROM freezes f WHERE f.case_id = c.id AND f.status = 'UNDER_REVIEW') AS review
       FROM cases c WHERE id = $1`,
      [caseId],
    );
    // The city takes actions in a closed case only while one of its freezes is under review.
    if (!rows[0] || (rows[0].status === 'closed' && !rows[0].review)) return;
    try {
      await step(caseId);
      failing.delete(caseId);
    } catch (err) {
      failing.add(caseId);
      console.error(`case ${caseId} (${trigger ?? 'event'}): ${err.message}`);
      await recordProblem(caseId, rows[0].run_pk, err);
      throw err; // the worker retries
    }
  });
}
