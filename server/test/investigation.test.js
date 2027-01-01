import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { config } from '../src/config.js';
import { query } from '../src/db.js';
import { investigate } from '../src/services/investigation.js';
import { at, caseInNewRun, city } from './support/engine.js';

// Stands in for mlserver: gives the prepared answers in turn, and keeps what it was asked.
const asked = [];
let answers = [];
const ml = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  asked.push(JSON.parse(Buffer.concat(chunks)));
  const next = answers.length > 1 ? answers.shift() : answers[0];
  res.writeHead(next.status ?? 200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(next));
});
const answer = (fields = {}) => ({ methodVersion: 'test', needAccounts: [], needTransfers: [], accounts: [], ...fields });

const account = (id) => ({
  account: { account_id: id, type: 'PERSONAL', view: 'FULL', owner: 'Made Up', phone: '01XXX-555555', balance: 100, monthly: [] },
  transfers: [],
});

before(async () => {
  await new Promise((resolve) => ml.listen(0, '127.0.0.1', resolve));
  config.ML_SERVER_URL = `http://127.0.0.1:${ml.address().port}`;
  for (const id of ['BC-1', 'NB-2', 'SK-3']) city.accounts.set(id, account(id));
  for (const ref of ['TX-1', 'TX-2']) city.transfers.set(ref, { ref, at, amount: 500, from_account: 'BC-1', to_account: 'NB-2' });
});
after(() => ml.close());
beforeEach(() => {
  asked.length = 0;
});

const failuresOf = async (runPk) =>
  (await query(`SELECT recovered FROM failures WHERE run_pk = $1 AND kind = 'ml_error'`, [runPk])).rows;

test('looks up what the ML service asks for until nothing is missing', async () => {
  const run = await caseInNewRun();
  answers = [answer({ needAccounts: ['NB-2'] }), answer({ needAccounts: ['SK-3'], needTransfers: ['TX-2'] }), answer()];
  const result = await investigate({ ...run, callerAccounts: ['BC-1'], reported: ['TX-1'] });

  assert.equal(result.complete, true);
  assert.deepEqual(asked.map((a) => a.accounts.length), [1, 2, 3]);
  assert.deepEqual(asked.at(-1).transfers.map((t) => t.ref), ['TX-1', 'TX-2']);
  assert.ok(asked[0].now);
});

test('never sends names or phone numbers', async () => {
  const run = await caseInNewRun();
  answers = [answer()];
  await investigate({ ...run, callerAccounts: ['BC-1'], reported: ['TX-1'] });
  assert.doesNotMatch(JSON.stringify(asked), /Made Up|01XXX/);
});

test('an unknown transfer is reported, and not asked for again', async () => {
  const run = await caseInNewRun();
  answers = [answer({ needTransfers: ['TX-404'], needAccounts: ['DW-404'] })];
  const result = await investigate({ ...run, callerAccounts: ['BC-1'], reported: ['TX-404'] });
  assert.deepEqual(result.notFound.sort(), ['DW-404', 'TX-404']);
  assert.equal(asked.length, 2);
});

test('sends our own freezes, and says which belong to this case', async () => {
  const run = await caseInNewRun();
  const add = (caseId, amount, status) => query(
    `INSERT INTO freezes (run_pk, case_id, bank_id, account_id, amount, status) VALUES ($1, $2, 'NEON', 'NB-2', $3, $4)`,
    [run.runPk, caseId, amount, status],
  );
  await add(run.caseId, 100, 'REQUESTED');
  await add(null, 200, 'ACTIVE');
  await add(run.caseId, 300, 'REJECTED');
  await add(run.caseId, 400, 'RELEASED');
  answers = [answer()];
  await investigate({ ...run, callerAccounts: ['BC-1'], reported: ['TX-1'] });
  const holds = asked[0].holds.map((h) => [h.amount, h.sameTheft]).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(holds, [[100, true], [200, false]]);
});

test('tries again once, then fails clearly and records it', async () => {
  const run = await caseInNewRun();
  const input = { ...run, callerAccounts: ['BC-1'], reported: ['TX-1'] };
  answers = [{ status: 500 }, answer()];
  await investigate(input);
  assert.equal((await failuresOf(run.runPk)).length, 0);

  answers = [{ status: 500 }];
  await assert.rejects(investigate(input), { status: 503, code: 'ML_UNAVAILABLE' });
  assert.deepEqual(await failuresOf(run.runPk), [{ recovered: false }]);

  answers = [answer()];
  await investigate(input);
  assert.deepEqual(await failuresOf(run.runPk), [{ recovered: true }]);
});

test('an answer that is not what we expect is not used', async () => {
  const run = await caseInNewRun();
  answers = [answer({ accounts: [{ accountId: 'NB-2', freezeLimit: -5, involvement: 'likely' }] })];
  await assert.rejects(investigate({ ...run, callerAccounts: ['BC-1'] }), { code: 'ML_UNAVAILABLE' });
});

test('an ML service that is not running gives the same clear error', async () => {
  const run = await caseInNewRun();
  const working = config.ML_SERVER_URL;
  config.ML_SERVER_URL = 'http://127.0.0.1:1';
  try {
    await assert.rejects(investigate({ ...run, callerAccounts: ['BC-1'] }), { status: 503, code: 'ML_UNAVAILABLE' });
  } finally {
    config.ML_SERVER_URL = working;
  }
});
