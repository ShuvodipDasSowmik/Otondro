// Shared by the engine tests: a fake city, a running worker, and short ways to send events and wait.
import { after, before } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pool, query } from '../../src/db.js';
import * as actions from '../../src/services/cityActions.js';
import { storeEvent } from '../../src/services/events.js';
import { onEvent, startWorker, stopWorker, wake } from '../../src/services/eventWorker.js';
import { startFakeCity } from './fakeCity.js';

export const city = await startFakeCity();
export const handled = [];
let onMessage = async () => {};
export const setMessageHandler = (fn) => (onMessage = fn);

before(async () => {
  onEvent('MESSAGE', async (event, ctx) => {
    handled.push(`start ${event.id}`);
    await onMessage(event, ctx);
    handled.push(`end ${event.id}`);
  });
  onEvent('ACTION_RESULT', async (event, ctx) => handled.push(`${ctx.action.type} ${ctx.action.status}`));
  await startWorker();
});

after(async () => {
  await stopWorker();
  await city.stop();
  await pool.end();
});

export const at = '2027-01-01T23:00:00+06:00';
export const send = async (event) => {
  const stored = await storeEvent({ at, ...event });
  if (stored) wake();
  return stored;
};
export const message = (run_id, n, id, text = 'help') =>
  ({ run_id, n, kind: 'MESSAGE', id, bank: 'BCB', customer: { id: 'C-1', name: 'Rahim', accounts: [] }, text, transfer_ref: null, attachments: [] });
export const until = async (check, what) => {
  for (let i = 0; i < 400; i++) {
    const value = await check();
    if (value) return value;
    await sleep(25);
  }
  throw new Error(`waited too long for: ${what}`);
};
export const statusOf = async (run_id, n) =>
  (await query('SELECT e.status FROM events e JOIN runs r ON r.id = e.run_pk WHERE r.run_id = $1 AND e.n = $2 ORDER BY r.created_at DESC', [run_id, n])).rows[0]?.status;
export const settled = (run_id, n) => until(async () => ['done', 'skipped', 'failed'].includes(await statusOf(run_id, n)), `${run_id}#${n}`);

let nextRun = 100;
export async function caseInNewRun() {
  const runId = `R-${nextRun++}`;
  const { run_pk: runPk } = await send(message(runId, 1, 'MSG-1'));
  await settled(runId, 1);
  const row = await actions.openCase({ runPk, messageIds: ['MSG-1'], title: 'Theft' });
  return { runId, runPk, caseId: row.id, cityCaseId: row.city_case_id };
}
export const freezeAction = { type: 'REQUEST_FREEZE', account_id: 'NB-4471', amount: 50000, basis: 'DOC-1', evidence: ['TX-1'] };
export const freezesOf = async (caseId) => (await query('SELECT * FROM freezes WHERE case_id = $1', [caseId])).rows;
export const actionOf = async (caseId, type) =>
  (await query('SELECT * FROM actions WHERE case_id = $1 AND type = $2', [caseId, type])).rows;
