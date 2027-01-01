// Synthetic officer reviews, in memory only, fed to the real model code (pipeline/shadowModel.js).
// The labels follow a rule invented below plus chance, so the results show that the code can learn a pattern.
// They say nothing about real fraud cases or about how many real reviews would be needed.
import { findModel, saveModel } from './pipeline/shadow.js';
import { explain, plainFeature, predict, train } from './pipeline/shadowModel.js';

const CURVE = [10, 20, 40, 80, 160, 320, 738];
const REPEATS = 3; // small training sets are noisy: each point is an average
const HELD_OUT = 1000;
const ITERATIONS = 150;
export const PLANNING_TARGET = { reviewed: 738, wrong: 185 };

const BANKS = ['BCB', 'DOEL', 'NEON', 'OHB', 'SKY'];
const SCAMS = ['OTP_OR_CODE', 'FAKE_OFFER', 'FAKE_SELLER', 'SIM_SWAP', 'IMPERSONATION', 'OTHER'];
const BANDS = ['UNDER_10K', '10K_25K', '25K_50K', '50K_100K', 'OVER_100K'];

// mulberry32: small seeded generator, so every run gives the same reviews
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The hidden rule: log-odds that an officer marks the decision wrong.
function hiddenScore({ decision, signs, involvement, evidence }) {
  const { knownSender, steadyShop, simChanged, newAccount } = signs;
  if (decision === 'RELEASE') {
    return -1.4 + 2 * simChanged + 1.2 * newAccount - 1.5 * knownSender - steadyShop
      + 1.2 * (involvement === 'likely') - evidence.includes('STATEMENT');
  }
  return -1.6 + 2.2 * knownSender + 1.9 * steadyShop + 1.4 * (involvement === 'unlikely')
    - 1.6 * simChanged - 1.2 * newAccount - (involvement === 'likely') - 0.5 * evidence.includes('POLICE_REPORT');
}

export function syntheticReviews(count, seed) {
  const next = random(seed);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const chance = (p) => next() < p;
  return Array.from({ length: count }, () => {
    const release = chance(0.2);
    const amount = Math.round(2000 * 75 ** next());
    const pattern = {
      decision: release ? 'RELEASE' : pick(['FREEZE', 'FREEZE', 'CONFIRM', 'KEEP_FREEZE']),
      caseKind: release ? 'RELEASE_REQUEST' : 'REPORT',
      bankId: pick(BANKS),
      scamType: pick(SCAMS),
      amount,
      amountBand: BANDS[amount < 10_000 ? 0 : amount <= 25_000 ? 1 : amount <= 50_000 ? 2 : amount <= 100_000 ? 3 : 4],
      evidence: ['TRACE', 'ACCOUNT_CHECK', 'STATEMENT', 'POLICE_REPORT'].filter((_, i) => chance([0.8, 0.5, 0.25, 0.2][i])),
      involvement: pick(['likely', 'unclear', 'unlikely']),
      signs: { knownSender: chance(0.25), steadyShop: chance(0.2), simChanged: chance(0.2), newAccount: chance(0.25) },
    };
    const label = chance(1 / (1 + Math.exp(-hiddenScore(pattern)))) ? 1 : 0;
    const reason = !label ? null : release ? 'WRONG_RELEASE' : pick(['SHOULD_NOT_FREEZE', 'SHOULD_NOT_FREEZE', 'SHOULD_NOT_FREEZE', 'WRONG_ACCOUNT', 'WRONG_AMOUNT']);
    return { pattern, label, reason };
  });
}

const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
const clip = (p) => Math.min(1 - 1e-9, Math.max(1e-9, p));

/** Accuracy, log-loss and Brier of a probability function on rows it never saw. */
function score(rows, probabilityOf) {
  const pairs = rows.map((r) => [probabilityOf(r.pattern), r.label]);
  return {
    accuracy: mean(pairs.map(([p, y]) => Number((p >= 0.5) === Boolean(y)))),
    logLoss: mean(pairs.map(([p, y]) => -Math.log(clip(y ? p : 1 - p)))),
    brier: mean(pairs.map(([p, y]) => (p - y) ** 2)),
    caught: pairs.filter(([p, y]) => y && p >= 0.5).length,
    flagged: pairs.filter(([p]) => p >= 0.5).length,
  };
}

// "No model": every decision is correct; its probability of wrong is the share seen in training.
function baselineScore(held, trainingRows) {
  const share = mean(trainingRows.map((r) => r.label));
  const result = score(held, () => share);
  return { ...result, name: 'always correct' };
}

const averageOf = (list) => Object.fromEntries(['accuracy', 'logLoss', 'brier'].map((k) => [k, mean(list.map((s) => s[k]))]));

function curvePoint(n, held) {
  const runs = [];
  for (let seed = 1; seed <= REPEATS; seed++) {
    const rows = syntheticReviews(n, 1000 + seed);
    const model = train(rows, { iterations: ITERATIONS });
    if (model) runs.push({ model: score(held, (p) => predict(model, p)), baseline: baselineScore(held, rows) });
  }
  if (!runs.length) return { n, trained: false, model: null, baseline: null };
  return { n, trained: true, model: averageOf(runs.map((r) => r.model)), baseline: averageOf(runs.map((r) => r.baseline)) };
}

/**
 * The smallest size from which every larger one also passes, so one lucky run doesn't count.
 * beatsBaseline: 1.5 points more accurate with lower log-loss. plateau: within 1.5 points of the largest set
 * (null when only the largest qualifies: it has not levelled off).
 */
export function reviewsNeeded(curve) {
  const trained = curve.filter((c) => c.trained);
  const best = trained.at(-1);
  const from = (passes) => trained.find((_, i) => trained.slice(i).every(passes))?.n ?? null;
  const plateau = from((c) => c.model.accuracy >= best.model.accuracy - 0.015);
  return {
    beatsBaseline: from((c) => c.model.accuracy >= c.baseline.accuracy + 0.015 && c.model.logLoss < c.baseline.logLoss),
    plateau: plateau === best.n ? null : plateau,
    planningTarget: PLANNING_TARGET,
  };
}

const NEW_DECISIONS = [
  ['Freeze at NEON, sender already known, steady shop', { decision: 'FREEZE', caseKind: 'REPORT', bankId: 'NEON', scamType: 'FAKE_SELLER', amount: 38500, amountBand: '25K_50K', evidence: ['TRACE'], involvement: 'unlikely', signs: { knownSender: true, steadyShop: true } }],
  ['Freeze at BCB, SIM changed, new account', { decision: 'FREEZE', caseKind: 'REPORT', bankId: 'BCB', scamType: 'SIM_SWAP', amount: 64000, amountBand: '50K_100K', evidence: ['TRACE', 'ACCOUNT_CHECK'], involvement: 'likely', signs: { simChanged: true, newAccount: true } }],
  ['Release at SKY, statement attached, known sender', { decision: 'RELEASE', caseKind: 'RELEASE_REQUEST', bankId: 'SKY', scamType: 'OTHER', amount: 14200, amountBand: '10K_25K', evidence: ['STATEMENT'], involvement: 'unlikely', signs: { knownSender: true } }],
  ['Freeze at DOEL, part unclear, no warning signs', { decision: 'FREEZE', caseKind: 'REPORT', bankId: 'DOEL', scamType: 'FAKE_OFFER', amount: 8700, amountBand: 'UNDER_10K', evidence: ['TRACE'], involvement: 'unclear', signs: {} }],
];

function countsOf(rows) {
  const wrong = rows.filter((r) => r.label).length;
  const wrongByReason = {};
  for (const { reason } of rows) if (reason) wrongByReason[reason] = (wrongByReason[reason] ?? 0) + 1;
  return { decisions: rows.length, reviewed: rows.length, correct: rows.length - wrong, wrong, notReviewed: 0, appliedCount: 0, staleCount: 0, wrongByReason };
}

// Training blocks the thread, so other requests get a turn between the curve points.
let trainedModel = null;
const breathe = () => new Promise((resolve) => setImmediate(resolve));

async function build() {
  const reviews = syntheticReviews(PLANNING_TARGET.reviewed, 42);
  const held = syntheticReviews(HELD_OUT, 9001); // a separate set the models never see
  const model = train(reviews, { iterations: ITERATIONS });
  trainedModel = model;
  const learningCurve = [];
  for (const n of CURVE) {
    await breathe();
    learningCurve.push(curvePoint(n, held));
  }
  const totals = countsOf(reviews);
  return {
    sample: true,
    generatedBy: 'real shadowModel.js on synthetic reviews',
    reviews: {
      total: totals.reviewed,
      wrong: totals.wrong,
      totals,
      byBank: BANKS.map((bankId) => ({ bankId, name: bankId, ...countsOf(reviews.filter((r) => r.pattern.bankId === bankId)) })),
      byReason: totals.wrongByReason,
    },
    model: {
      stats: model.stats,
      topWeights: model.featureNames
        .map((feature, i) => ({ feature, weight: model.weights[i], plain: plainFeature(feature) }))
        .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
        .slice(0, 8),
    },
    heldOut: { n: held.length, wrong: held.filter((r) => r.label).length, ...score(held, (p) => predict(model, p)), baseline: baselineScore(held, reviews) },
    learningCurve,
    reviewsNeeded: reviewsNeeded(learningCurve),
    examples: NEW_DECISIONS.map(([label, pattern]) => ({ label, probability: predict(model, pattern), explanation: explain(model, pattern) })),
  };
}

let cached = null;
let stored = null;

/**
 * Deterministic, so computed once per process (a few seconds the first time).
 * The synthetic reviews stay here; the model trained on them is stored as the shadow model in use,
 * marked as trained on synthetic reviews. The shadow model only logs predictions, it never decides.
 */
export async function runDemo() {
  cached ??= build().catch((err) => {
    cached = null;
    throw err;
  });
  const result = await cached;
  // Same seed, same model: reuse the stored one after a restart instead of saving it again.
  stored ??= findModel('synthetic_reviews').then((found) => found ?? saveModel(trainedModel, 'synthetic_reviews')).catch((err) => {
    stored = null;
    throw err;
  });
  return { ...result, stored: await stored };
}
