import assert from 'node:assert/strict';
import { test } from 'node:test';
import { query } from '../src/db.js';
import * as actions from '../src/services/cityActions.js';
import { getAccount } from '../src/services/cityClient.js';
import { actionOf, at, caseInNewRun, city, freezeAction, freezesOf, handled, send, settled } from './support/engine.js';
import { isAction } from './support/fakeCity.js';

test('at most 10 requests a second for one run', async () => {
  const start = city.requests.length;
  await Promise.all(Array.from({ length: 20 }, (_, i) => getAccount('R-RATE', `BC-${i}`)));
  const times = city.requests.slice(start).filter((r) => r.path.includes('R-RATE')).map((r) => r.at);
  assert.equal(times.length, 20);
  for (let i = 10; i < times.length; i++) assert.ok(times[i] - times[i - 10] >= 950, 'more than 10 in a second');
});

test('a freeze goes from sent to active, and the same key never acts twice', async () => {
  const { runId, runPk, caseId } = await caseInNewRun();
  const row = await actions.startAction(caseId, freezeAction, 'freeze:1');
  assert.equal(row.status, 'sent');
  assert.equal((await actions.startAction(caseId, freezeAction, 'freeze:1')).id, row.id);
  assert.equal((await freezesOf(caseId))[0].status, 'REQUESTED');
  city.freezes.set('FZ-1', { freeze_id: 'FZ-1', account_id: 'NB-4471', amount: 50000, kind: 'TEMPORARY', status: 'ACTIVE' });
  await send({ run_id: runId, n: 2, kind: 'ACTION_RESULT', action_id: row.city_action_id, result: { status: 'ACCEPTED', freeze_id: 'FZ-1', kind: 'TEMPORARY' } });
  await settled(runId, 2);
  const [freeze] = await freezesOf(caseId);
  assert.deepEqual([freeze.status, freeze.kind, freeze.bank_id, freeze.city_freeze_id], ['ACTIVE', 'TEMPORARY', 'NEON', 'FZ-1']);
  assert.ok(handled.includes('REQUEST_FREEZE done'));
  const step = await query("SELECT city_at FROM case_steps WHERE case_id = $1 AND actor = 'result'", [caseId]);
  assert.equal(step.rows[0].city_at, at, 'the time of the event, not of our handling');

  await send({ run_id: runId, n: 3, kind: 'RULE_CHANGE', bank: 'NEON', withdrawn: 'DOC-1', document: { id: 'DOC-2' }, freezes_under_review: ['FZ-1'] });
  await settled(runId, 3);
  assert.equal((await freezesOf(caseId))[0].status, 'UNDER_REVIEW');
  await send({ run_id: runId, n: 4, kind: 'FREEZE_LAPSED', freeze_id: 'FZ-1', account_id: 'NB-4471', amount: 50000 });
  await settled(runId, 4);
  assert.equal((await freezesOf(caseId))[0].status, 'LAPSED');
  const { rows } = await query('SELECT banks FROM cases WHERE id = $1', [caseId]);
  assert.deepEqual(rows[0].banks, ['BCB', 'NEON']);
  assert.equal((await query('SELECT 1 FROM failures WHERE run_pk = $1', [runPk])).rows.length, 0);
});

test('lost answer, but the bank got the freeze: found, not sent again', async () => {
  const { caseId } = await caseInNewRun();
  const sentBefore = city.actionPosts('REQUEST_FREEZE').length;
  city.failNext.push({ match: isAction('REQUEST_FREEZE'), status: 504, error: 'BANK_TIMEOUT', happens: true });
  const row = await actions.startAction(caseId, freezeAction, 'freeze:1');
  assert.equal(row.status, 'sent');
  assert.equal(city.actionPosts('REQUEST_FREEZE').length, sentBefore + 1);
  const { rows } = await query('SELECT recovered FROM failures WHERE case_id = $1', [caseId]);
  assert.deepEqual(rows, [{ recovered: true }]);
});

test('lost answer, and the bank never got the freeze: asked first, then sent again with the same key', async () => {
  const { runId, caseId } = await caseInNewRun();
  const before = city.actionPosts('REQUEST_FREEZE').length;
  city.failNext.push({ match: isAction('REQUEST_FREEZE'), status: 504, error: 'BANK_TIMEOUT' });
  const row = await actions.startAction(caseId, freezeAction, 'freeze:1');
  assert.equal(row.status, 'unknown');
  const [list] = await actionOf(caseId, 'LIST_REQUESTS');
  assert.equal(list.status, 'sent');
  assert.equal(city.actionPosts('REQUEST_FREEZE').length, before + 1, 'nothing is sent before the list arrives');
  await send({ run_id: runId, n: 2, kind: 'ACTION_RESULT', action_id: list.city_action_id, result: { requests: [] } });
  await settled(runId, 2);
  const posts = city.actionPosts('REQUEST_FREEZE').slice(before);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].key, posts[1].key);
  assert.equal((await actionOf(caseId, 'REQUEST_FREEZE'))[0].status, 'sent');
});

test('the list shows that an unclear freeze was accepted: saved and passed on, not sent again', async () => {
  const { runId, caseId } = await caseInNewRun();
  const before = city.actionPosts('REQUEST_FREEZE').length;
  const doneBefore = handled.filter((h) => h === 'REQUEST_FREEZE done').length;
  city.failNext.push({ match: isAction('REQUEST_FREEZE'), status: 504, error: 'BANK_TIMEOUT' });
  await actions.startAction(caseId, freezeAction, 'freeze:1');
  const [list] = await actionOf(caseId, 'LIST_REQUESTS');
  const request = { sent_at: at, account_id: 'NB-4471', amount: 50000, basis: 'DOC-1', status: 'ACCEPTED', freeze_id: 'FZ-9', kind: 'TEMPORARY' };
  await send({ run_id: runId, n: 2, kind: 'ACTION_RESULT', action_id: list.city_action_id, result: { requests: [request] } });
  await settled(runId, 2);
  assert.equal(city.actionPosts('REQUEST_FREEZE').length, before + 1);
  assert.equal((await freezesOf(caseId))[0].city_freeze_id, 'FZ-9');
  assert.equal(handled.filter((h) => h === 'REQUEST_FREEZE done').length, doneBefore + 1);
});

test('requests sent after the list was made are not mistaken for the unclear one', async () => {
  const { runId, caseId } = await caseInNewRun();
  city.failNext.push({ match: isAction('REQUEST_FREEZE'), status: 504, error: 'BANK_TIMEOUT' });
  const unclear = await actions.startAction(caseId, freezeAction, 'freeze:1');
  const [list] = await actionOf(caseId, 'LIST_REQUESTS');
  await actions.startAction(caseId, freezeAction, 'freeze:2'); // looks the same, but is not in the list
  const before = city.actionPosts('REQUEST_FREEZE').length;
  const request = { sent_at: at, account_id: 'NB-4471', amount: 50000, basis: 'DOC-1', status: 'REJECTED', reason: 'OVER_LIMIT' };
  await send({ run_id: runId, n: 2, kind: 'ACTION_RESULT', action_id: list.city_action_id, result: { requests: [request] } });
  await settled(runId, 2);
  const row = (await actionOf(caseId, 'REQUEST_FREEZE')).find((a) => a.id === unclear.id);
  assert.deepEqual([row.status, row.reason], ['rejected', 'OVER_LIMIT']);
  assert.equal(city.actionPosts('REQUEST_FREEZE').length, before, 'nothing is sent again');
});

test('a bank that is down: the action waits, is sent again, and is not called unclear', async () => {
  const { runPk, caseId } = await caseInNewRun();
  const before = city.actionPosts('REQUEST_FREEZE').length;
  const down = { match: isAction('REQUEST_FREEZE'), status: 503, error: 'BANK_UNAVAILABLE' };
  city.failNext.push(down, down, down, down);
  const row = await actions.startAction(caseId, freezeAction, 'freeze:1');
  assert.deepEqual([row.status, row.reason], ['pending', 'BANK_DOWN']);
  await query("UPDATE actions SET updated_at = now() - interval '1 minute' WHERE id = $1", [row.id]);
  await actions.settleUnclearActions(runPk);
  const [sent] = await actionOf(caseId, 'REQUEST_FREEZE');
  assert.deepEqual([sent.status, sent.reason], ['sent', null]);
  assert.equal(city.actionPosts('REQUEST_FREEZE').length, before + 5);
  assert.equal((await actionOf(caseId, 'LIST_REQUESTS')).length, 0);
});

test('a release that is refused because it already worked counts as done', async () => {
  const { runId, caseId } = await caseInNewRun();
  city.freezes.set('FZ-7', { freeze_id: 'FZ-7', account_id: 'NB-4471', amount: 1, kind: 'TEMPORARY', status: 'RELEASED' });
  const row = await actions.startAction(caseId, { type: 'RELEASE_FREEZE', freeze_id: 'FZ-7', reason: 'salary', evidence: [] }, 'release:1');
  await send({ run_id: runId, n: 2, kind: 'ACTION_RESULT', action_id: row.city_action_id, result: { status: 'REJECTED', reason: 'FREEZE_ENDED' } });
  await settled(runId, 2);
  assert.equal((await actionOf(caseId, 'RELEASE_FREEZE'))[0].status, 'done');
});

test('a request refused because the freeze had ended: our records no longer call it active', async () => {
  const { runId, runPk, caseId } = await caseInNewRun();
  city.freezes.set('FZ-8', { freeze_id: 'FZ-8', account_id: 'NB-4471', amount: 5, kind: 'TEMPORARY', status: 'LAPSED' });
  await query(
    `INSERT INTO freezes (run_pk, case_id, bank_id, account_id, amount, kind, status, city_freeze_id)
     VALUES ($1, $2, 'NEON', 'NB-4471', 5, 'TEMPORARY', 'ACTIVE', 'FZ-8')`, [runPk, caseId]);
  const row = await actions.startAction(caseId, { type: 'CONFIRM_FREEZE', freeze_id: 'FZ-8', basis: 'DOC-1', evidence: [] }, 'confirm:1');
  await send({ run_id: runId, n: 2, kind: 'ACTION_RESULT', action_id: row.city_action_id, result: { status: 'REJECTED', reason: 'FREEZE_ENDED' } });
  await settled(runId, 2);
  assert.equal((await actionOf(caseId, 'CONFIRM_FREEZE'))[0].reason, 'FREEZE_ENDED');
  assert.equal((await freezesOf(caseId))[0].status, 'LAPSED');
});

test('a refused freeze keeps its reason, and a clear no is not repeated', async () => {
  const { runId, caseId } = await caseInNewRun();
  const row = await actions.startAction(caseId, freezeAction, 'freeze:1');
  await send({ run_id: runId, n: 2, kind: 'ACTION_RESULT', action_id: row.city_action_id, result: { status: 'REJECTED', reason: 'EVIDENCE_MISSING' } });
  await settled(runId, 2);
  assert.equal((await actionOf(caseId, 'REQUEST_FREEZE'))[0].reason, 'EVIDENCE_MISSING');
  assert.equal((await freezesOf(caseId))[0].status, 'REJECTED');

  const before = city.actionPosts('SEND_CODE').length;
  city.failNext.push({ match: isAction('SEND_CODE'), status: 404, error: 'ACCOUNT_NOT_FOUND' });
  const code = await actions.startAction(caseId, { type: 'SEND_CODE', account_id: 'BC-0' }, 'code:1');
  assert.deepEqual([code.status, code.reason], ['rejected', 'ACCOUNT_NOT_FOUND']);
  assert.equal(city.actionPosts('SEND_CODE').length, before + 1);
});

test('opening a case twice gives the same case, and closing is recorded once', async () => {
  const { runPk, caseId } = await caseInNewRun();
  assert.equal((await actions.openCase({ runPk, messageIds: ['MSG-1'] })).id, caseId);
  const close = { outcome: 'LOST', messageToCaller: 'Sorry. Call 01712345678', reportToBank: 'Money gone', evidence: [] };
  await actions.closeCase(caseId, close);
  const row = await actions.closeCase(caseId, close);
  assert.deepEqual([row.status, row.outcome], ['closed', 'LOST']);
  assert.ok(!row.message_to_caller.includes('01712345678'));
  const { rows } = await query("SELECT 1 FROM case_steps WHERE case_id = $1 AND title = 'Closed the case'", [caseId]);
  assert.equal(rows.length, 1);
});
