import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewsNeeded, runDemo, syntheticReviews } from '../src/services/mlDemo.js';

test('synthetic reviews are reproducible from their seed', () => {
  assert.deepEqual(syntheticReviews(20, 7), syntheticReviews(20, 7));
});

test('the demo is labelled as a sample and reports the model against the baseline', async () => {
  const result = await runDemo();
  assert.equal(result.sample, true);
  assert.equal(result.reviews.total, 738);
  assert.equal(result.learningCurve[0].trained, false); // 10 reviews are below the model's minimum
  assert.ok(result.heldOut.accuracy > 0 && result.heldOut.accuracy <= 1);
  assert.equal(result.heldOut.baseline.caught, 0);
});

test('reviews needed is null when no size beats the baseline', () => {
  const point = { trained: true, model: { accuracy: 0.7, logLoss: 0.6 }, baseline: { accuracy: 0.7, logLoss: 0.6 } };
  assert.equal(reviewsNeeded([{ n: 20, ...point }]).beatsBaseline, null);
});
