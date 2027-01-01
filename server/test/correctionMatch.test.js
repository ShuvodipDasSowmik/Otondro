import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { config } from '../src/config.js';
import { query } from '../src/db.js';
import { fingerprintOf, similarCorrections } from '../src/services/correctionMatch.js';
import { caseInNewRun } from './support/engine.js';

let asked;
let matches = [];
const ml = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  asked = JSON.parse(Buffer.concat(chunks));
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ matches }));
});
before(async () => {
  await new Promise((resolve) => ml.listen(0, '127.0.0.1', resolve));
  config.ML_SERVER_URL = `http://127.0.0.1:${ml.address().port}`;
});
after(() => ml.close());

const theft = {
  kind: 'THEFT', releaseTarget: null,
  holders: [{ accountId: 'NB-1', bankId: 'NEON', stolenArrived: 900, risk: { shop: 'no' } },
    { accountId: 'BC-2', bankId: 'BCB', stolenArrived: 400, risk: { shop: 'yes' } }],
};

test('the fingerprint is about the account that was acted on', () => {
  assert.deepEqual(fingerprintOf(theft, 'FREEZE', 'BC-2'),
    { decision: 'FREEZE', caseKind: 'THEFT', bankId: 'BCB', amount: 400, facts: { shop: 'yes' } });
  const release = { ...theft, kind: 'RELEASE_REQUEST', releaseTarget: { accountId: 'NB-1', amount: 800, facts: { dealtBefore: true } } };
  const { amount, facts } = fingerprintOf(release, 'RELEASE', 'NB-1');
  assert.deepEqual([amount, facts], [800, { dealtBefore: true }]);
});

test('finds corrections of the same kind, and keeps the reason on our side', async () => {
  assert.deepEqual(await similarCorrections(theft, 'FREEZE'), []);

  const { caseId } = await caseInNewRun();
  const { rows: [officer] } = await query(
    `INSERT INTO users (email, full_name, role, bank_id, password_hash, status)
     VALUES ('made-up@bank.example', 'Made Up', 'bank_officer', 'BCB', 'x', 'approved') RETURNING id`);
  const save = async (decision, reason) => (await query(
    `INSERT INTO corrections (case_id, bank_id, officer_id, reason, kind, fingerprint)
     VALUES ($1, 'BCB', $2, $3, 'SHOULD_NOT_FREEZE', $4) RETURNING id`,
    [caseId, officer.id, reason, { ...fingerprintOf(theft, decision, 'BC-2') }])).rows[0].id;
  const id = await save('FREEZE', 'An honest shop');
  await save('CLOSE', 'Other decision');

  matches = [{ id, similarity: 0.9, matchedOn: ['a steady shop'] }];
  assert.deepEqual(await similarCorrections(theft, 'FREEZE'),
    [{ id, kind: 'SHOULD_NOT_FREEZE', reason: 'An honest shop', matchedOn: ['a steady shop'] }]);
  assert.deepEqual(asked.corrections.map((c) => c.id), [id]);
  assert.doesNotMatch(JSON.stringify(asked), /honest shop/);
});
