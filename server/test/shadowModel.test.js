import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { shadowModel } from '../src/services/adminMonitor.js';
import { observe, predict as shadowPredict, trainShadowModel } from '../src/services/pipeline/shadow.js';
import { explain, featuresOf, predict, train } from '../src/services/pipeline/shadowModel.js';

after(() => pool.end());

const pattern = (simChanged, over = {}) => ({
  decision: 'FREEZE', caseKind: 'THEFT', bankId: 'BCB', amount: 20_000, amountBand: '10K_25K', scamType: 'OTHER',
  involvement: null, evidence: ['sms'], signs: { simChanged }, documentId: null, ...over,
});
// Separable: wrong exactly when the SIM sign is on.
const toy = Array.from({ length: 30 }, (_, i) => ({ pattern: pattern(i % 3 === 0), label: i % 3 === 0 ? 1 : 0 }));

test('features are fixed words, signs and the amount', () => {
  const features = featuresOf(pattern(true));
  assert.equal(features['decision=FREEZE'], 1);
  assert.equal(features['family=freeze'], 1);
  assert.equal(features['sign:simChanged'], 1);
  assert.equal(features['evidence:sms'], 1);
  assert.ok(features.logAmount > 4);
});

test('a separable toy set is learned and beats the baseline', () => {
  const model = train(toy);
  assert.ok(predict(model, pattern(true)) > 0.6); // calibrated to the real share of wrong ones (1 in 3)
  assert.ok(predict(model, pattern(false)) < 0.2);
  assert.equal(model.stats.evaluation.method, 'leave-one-out');
  assert.equal(model.stats.evaluation.accuracy, 1);
  assert.ok(model.stats.evaluation.logLoss < model.stats.baseline.logLoss);
  assert.equal(explain(model, pattern(true))[0].feature, 'sign:simChanged');
});

test('regularisation shrinks the weights', () => {
  const size = (lambda) => train(toy, { lambda }).weights.reduce((s, w) => s + w * w, 0);
  assert.ok(size(10) < size(0.1));
});

test('too few labels give no model', () => {
  assert.equal(train(toy.slice(0, 19)), null);
  assert.equal(train(toy.map((r, i) => ({ ...r, label: i < 4 ? 1 : 0 }))), null);
  assert.equal(predict(null, pattern(true)), null);
});

test('with no reviews: insufficient data, nothing predicted or logged', async () => {
  config.SHADOW_MODEL = 'on';
  assert.equal((await trainShadowModel()).status, 'insufficient_data');
  assert.equal(await shadowPredict(pattern(true)), null);
  await observe(pattern(true), {});
  const report = await shadowModel();
  assert.equal(report.status, 'insufficient_data');
  assert.deepEqual(report.labels, { total: 0, wrong: 0 });
  assert.deepEqual(report.recentPredictions, []);
});

test('with reviews: trains, stores, logs and reports', async () => {
  const run = (await query("INSERT INTO runs (city_fp, source, run_id, status) VALUES ('fp', 'test_runner', 'R-1', 'ENDED') RETURNING id")).rows[0].id;
  const caseId = (await query("INSERT INTO cases (run_pk, kind, title) VALUES ($1, 'THEFT', 't') RETURNING id", [run])).rows[0].id;
  const officer = (await query(
    "INSERT INTO users (email, password_hash, full_name, role, bank_id) VALUES ('o@x.test', 'x', 'O', 'bank_officer', 'BCB') RETURNING id",
  )).rows[0].id;
  for (const row of toy) {
    await query(
      `INSERT INTO corrections (case_id, bank_id, officer_id, reason, kind, fingerprint, verdict)
       VALUES ($1, 'BCB', $2, 'r', 'k', $3::jsonb, $4)`,
      [caseId, officer, JSON.stringify(row.pattern), row.label ? 'WRONG' : 'CORRECT'],
    );
  }
  const result = await trainShadowModel();
  assert.equal(result.status, 'trained');
  await observe(pattern(true), {});
  const report = await shadowModel();
  assert.equal(report.status, 'trained');
  assert.deepEqual(report.labels, { total: 30, wrong: 10 });
  assert.equal(report.topWeights[0].feature, 'sign:simChanged');
  assert.equal(report.recentPredictions.length, 1);
});

test('without migration 005 nothing crashes', async () => {
  await query('ALTER TABLE shadow_predictions RENAME TO hidden_predictions'); // in-memory test database only
  await query('ALTER TABLE shadow_models RENAME TO hidden_models');
  assert.equal((await shadowModel()).status, 'migration_pending');
  assert.equal((await trainShadowModel()).status, 'migration_pending');
});
