// Tries the whole chain once without AI, on the Test Runner only. The backend must be running and a problem started.
//   npm run smoke-run
// Opens a case for the first message and sends one action of most kinds. The freeze names a document that
// doesn't exist, so the bank must refuse it and no money is ever locked.
import { setTimeout as sleep } from 'node:timers/promises';
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { closeCase, openCase, startAction } from '../src/services/cityActions.js';
import { syncClock } from '../src/services/cityClock.js';
import { cityFp } from '../src/services/events.js';

const WAIT_MS = 180_000;

async function until(what, check) {
  for (const end = Date.now() + WAIT_MS; Date.now() < end; await sleep(1000)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}`);
}

async function main() {
  if (config.CITY_SOURCE !== 'test_runner') throw new Error('Only for the Test Runner');
  const message = await until('the first message', async () => (await query(
    `SELECT m.*, e.payload->'customer'->'accounts'->>0 AS account, r.run_id, r.seconds_per_minute
     FROM case_messages m JOIN runs r ON r.id = m.run_pk
     JOIN events e ON e.run_pk = r.id AND e.kind = 'MESSAGE' AND e.payload->>'id' = m.city_message_id
     WHERE r.city_fp = $1 AND r.status = 'RUNNING' AND m.case_id IS NULL ORDER BY r.created_at DESC, m.id LIMIT 1`,
    [cityFp],
  )).rows[0]);
  await syncClock({ id: message.run_pk, run_id: message.run_id, seconds_per_minute: message.seconds_per_minute });

  const { id: caseId, city_case_id: cityCaseId } = await openCase({
    runPk: message.run_pk, messageIds: [message.city_message_id], title: 'Smoke test, not a real decision', kind: 'UNKNOWN',
  });
  console.log(`opened ${cityCaseId} in ${message.run_id}`);
  const actions = [
    { type: 'ASK_CALLER', info: 'HOW_IT_HAPPENED', message_id: message.city_message_id },
    { type: 'LIST_REQUESTS' },
    ...(message.account ? [
      { type: 'WATCH_ACCOUNT', account_id: message.account, minutes: 10 },
      { type: 'REQUEST_FREEZE', account_id: message.account, amount: 1, basis: 'NO-SUCH-DOCUMENT', evidence: [message.account] },
    ] : []),
  ];
  for (const action of actions) {
    const { status, reason } = await startAction(caseId, action, `smoke:${action.type}`);
    console.log(`${action.type}: ${status}${reason ? ` (${reason})` : ''}`);
  }
  await until('the results', async () => (await query(
    `SELECT 1 FROM actions WHERE case_id = $1 HAVING bool_and(status IN ('done','rejected'))`, [caseId],
  )).rows[0]);
  await closeCase(caseId, { outcome: 'REJECTED', messageToCaller: 'This was a test.', reportToBank: 'Smoke test of our backend.' });
  console.log('all results arrived, case closed');
}

try {
  await main();
} finally {
  await pool.end();
}
