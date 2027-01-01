import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { query } from '../src/db.js';
import * as actions from '../src/services/cityActions.js';
import { storeEvent } from '../src/services/events.js';
import { startWorker, stopWorker } from '../src/services/eventWorker.js';
import { at, caseInNewRun, city, handled, message, send, setMessageHandler, settled, statusOf, until } from './support/engine.js';

test('the same event twice is saved and handled once', async () => {
  assert.ok(await send(message('R-1', 1, 'MSG-A')));
  assert.equal(await send(message('R-1', 1, 'MSG-A')), null);
  await settled('R-1', 1);
  await sleep(50);
  assert.equal(handled.filter((h) => h === 'start MSG-A').length, 1);
});

test('one case in order, other cases side by side', async () => {
  const { runId, runPk } = await caseInNewRun();
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  setMessageHandler(async (event, ctx) => {
    if (event.id !== 'MSG-2') return;
    await actions.addMessageToCase((await query('SELECT id FROM cases WHERE run_pk = $1', [ctx.runPk])).rows[0].id, 'MSG-2').catch(() => {});
    await query("UPDATE case_messages SET case_id = (SELECT id FROM cases WHERE run_pk = $1) WHERE run_pk = $1 AND city_message_id = 'MSG-2'", [runPk]);
    await gate;
  });
  await send(message(runId, 2, 'MSG-2'));
  await until(() => handled.includes('start MSG-2'), 'MSG-2 to start');
  await until(async () => (await query("SELECT 1 FROM case_messages WHERE run_pk = $1 AND city_message_id = 'MSG-2' AND case_id IS NOT NULL", [runPk])).rows[0], 'link');
  // Same case: must wait, although MSG-2 was linked only after it started.
  await send({ run_id: runId, n: 3, kind: 'CALLER_UPDATE', message_id: 'MSG-1', info: 'POLICE_REPORT', evidence_id: 'ST-9', text: 'here', attachments: [] });
  await send(message(runId, 4, 'MSG-OTHER'));
  await settled(runId, 4);
  assert.equal(await statusOf(runId, 3), 'new');
  assert.ok(!handled.includes('end MSG-2'));
  release();
  await settled(runId, 3);
  setMessageHandler(async () => {});
});

test('a handler that fails is tried again, then given up without blocking', async () => {
  let tries = 0;
  setMessageHandler(async (event) => {
    if (event.id === 'MSG-BAD') {
      tries += 1;
      throw new Error('call 01712345678');
    }
  });
  const { run_pk: runPk } = await send(message('R-2', 1, 'MSG-BAD'));
  await settled('R-2', 1);
  setMessageHandler(async () => {});
  assert.equal(tries, 3);
  assert.equal(await statusOf('R-2', 1), 'failed');
  const { rows } = await query('SELECT kind, detail FROM failures WHERE run_pk = $1', [runPk]);
  assert.equal(rows[0].kind, 'event_failed');
  assert.ok(!rows[0].detail.includes('01712345678'));
});

test('a bank that is down for a while does not cost us a message', async () => {
  let tries = 0;
  setMessageHandler(async (event) => {
    if (event.id === 'MSG-DOWN' && ++tries <= 3) throw Object.assign(new Error('down'), { group: 'busy' });
  });
  await send(message('R-2', 2, 'MSG-DOWN'));
  await until(async () => (await statusOf('R-2', 2)) === 'done', 'the bank to come back');
  setMessageHandler(async () => {});
  assert.equal(tries, 4);
});

test('banks connect, and the token is not kept in the event', async () => {
  const joined = { run_id: 'R-3', n: 1, kind: 'BANK_JOINED', bank: 'BCB', name: 'Byte City Bank', token: 'secret-1' };
  city.failNext.push({ match: (m, path) => path.endsWith('/connect'), status: 503, error: 'BANK_UNAVAILABLE' });
  const { run_pk: runPk } = await send(joined);
  await settled('R-3', 1);
  const { rows } = await query('SELECT connected FROM run_banks WHERE run_pk = $1', [runPk]);
  assert.equal(rows[0].connected, true);
  assert.equal((await query('SELECT payload FROM events WHERE run_pk = $1', [runPk])).rows[0].payload.token, undefined);
});

test('R-1 from a new city container is a new run, and the old records stay', async () => {
  const joined = (token) => ({ run_id: 'R-4', n: 1, kind: 'BANK_JOINED', bank: 'BCB', name: 'x', token });
  const first = await send(joined('night-1'));
  await settled('R-4', 1);
  assert.equal(await send(joined('night-1')), null);
  const second = await send(joined('night-2'));
  assert.ok(second);
  assert.notEqual(second.run_pk, first.run_pk);
  const { rows } = await query("SELECT status FROM runs WHERE run_id = 'R-4' ORDER BY created_at");
  assert.deepEqual(rows.map((r) => r.status), ['ENDED', 'JOINING']);
  await settled('R-4', 1);
});

test('after a restart, half-done and missed events are handled', async () => {
  await send(message('R-5', 1, 'MSG-R1'));
  await settled('R-5', 1);
  await stopWorker();
  const { run_pk: runPk } = await storeEvent({ at, ...message('R-5', 2, 'MSG-R2') });
  await query("UPDATE events SET status = 'processing' WHERE run_pk = $1 AND n = 2", [runPk]);
  city.inbox = [2, 3, 4].map((n) => ({ at, ...message('R-5', n, `MSG-R${n}`) }));
  await startWorker();
  city.inbox = [];
  for (const n of [2, 3, 4]) {
    await settled('R-5', n);
    assert.equal(handled.filter((h) => h === `start MSG-R${n}`).length, 1);
  }
  assert.ok(city.requests.some((r) => r.path.includes('/R-5/inbox?after=2')));
});
