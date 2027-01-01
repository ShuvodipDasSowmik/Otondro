// O3, phase 3: L2-regularised logistic regression on correction patterns. Pure functions, no database.
// P(an officer marks a decision WRONG | its pattern). One model; the decision family is a feature.
// It reads only fixed words, yes/no signs and the amount: the pattern has no names, phones or account ids.

export const MINIMUM = { total: 20, wrong: 5 };

const FREEZE_TYPE = ['FREEZE', 'CONFIRM', 'KEEP_FREEZE', 'ESCALATE'];
export function familyOfPattern({ decision, caseKind }) {
  if (FREEZE_TYPE.includes(decision)) return 'freeze';
  if (decision === 'RELEASE') return 'release';
  if (decision === 'CLOSE') return 'close';
  return caseKind === 'RELEASE_REQUEST' ? 'release' : 'freeze';
}

const CATEGORICAL = ['decision', 'caseKind', 'bankId', 'scamType', 'amountBand', 'involvement'];
const NUMERIC = ['logAmount'];

/** @returns {Object<string, number>} feature name -> value (before standardising). Absent means 0. */
export function featuresOf(pattern) {
  const out = { logAmount: Math.log10(Math.max(1, Number(pattern.amount) || 1)) };
  out[`family=${familyOfPattern(pattern)}`] = 1;
  for (const key of CATEGORICAL) if (pattern[key]) out[`${key}=${pattern[key]}`] = 1;
  if (pattern.documentId) out.hasDocument = 1;
  for (const [sign, on] of Object.entries(pattern.signs ?? {})) if (on) out[`sign:${sign}`] = 1;
  for (const kind of pattern.evidence ?? []) out[`evidence:${kind}`] = 1;
  return out;
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);

const vectorOf = (names, scale, features) =>
  names.map((name) => {
    const value = features[name] ?? 0;
    return scale[name] ? (value - scale[name].mean) / scale[name].sd : value;
  });

// Batch gradient descent with balanced class weights. Needs both classes.
function fit(rows, { lambda = 1, iterations = 1500 } = {}) {
  const features = rows.map((r) => featuresOf(r.pattern));
  const featureNames = [...new Set(features.flatMap(Object.keys))].sort();
  const n = rows.length;
  const scale = {};
  for (const name of NUMERIC) {
    const mean = features.reduce((s, f) => s + f[name], 0) / n;
    const sd = Math.sqrt(features.reduce((s, f) => s + (f[name] - mean) ** 2, 0) / n);
    scale[name] = { mean, sd: sd || 1 };
  }
  const x = features.map((f) => vectorOf(featureNames, scale, f));
  const y = rows.map((r) => r.label);
  const wrong = y.filter(Boolean).length;
  const classWeight = [n / (2 * (n - wrong)), n / (2 * wrong)];
  // A step no longer than 1 / (largest possible curvature), so the descent can't diverge.
  const rate = 1 / (x.reduce((s, row, i) => s + classWeight[y[i]] * (dot(row, row) + 1), 0) / (4 * n) + lambda / n);

  const weights = featureNames.map(() => 0);
  let bias = 0;
  for (let step = 0; step < iterations; step++) {
    const grad = weights.map((w) => (lambda * w) / n); // the intercept is not regularised
    let gradBias = 0;
    for (let i = 0; i < n; i++) {
      const err = (classWeight[y[i]] * (sigmoid(dot(weights, x[i]) + bias) - y[i])) / n;
      for (let j = 0; j < grad.length; j++) grad[j] += err * x[i][j];
      gradBias += err;
    }
    for (let j = 0; j < grad.length; j++) weights[j] -= rate * grad[j];
    bias -= rate * gradBias;
  }
  // The class weights made the model behave as if half were wrong. Shift back to the real share.
  bias += Math.log(wrong / (n - wrong));
  return { weights, bias, featureNames, scale };
}

const probabilityOf = (model, features) =>
  sigmoid(dot(model.weights, vectorOf(model.featureNames, model.scale, features)) + model.bias);

const logLoss = (p, label) => -Math.log(Math.min(1 - 1e-9, Math.max(1e-9, label ? p : 1 - p)));

// Leave-one-out up to 100 rows, else 10 folds. The baseline always answers "correct".
function evaluate(rows, opts) {
  const folds = rows.length <= 100 ? rows.length : 10;
  const sum = { hits: 0, loss: 0, baseHits: 0, baseLoss: 0 };
  for (let fold = 0; fold < folds; fold++) {
    const rest = rows.filter((_, i) => i % folds !== fold);
    const held = rows.filter((_, i) => i % folds === fold);
    const wrong = rest.filter((r) => r.label).length;
    const base = wrong / rest.length;
    const model = wrong && wrong < rest.length ? fit(rest, opts) : null;
    for (const row of held) {
      const p = model ? probabilityOf(model, featuresOf(row.pattern)) : base;
      sum.hits += Number((p >= 0.5) === Boolean(row.label));
      sum.loss += logLoss(p, row.label);
      sum.baseHits += Number(!row.label);
      sum.baseLoss += logLoss(base, row.label);
    }
  }
  const n = rows.length;
  return {
    evaluation: { method: folds === n ? 'leave-one-out' : '10-fold', accuracy: sum.hits / n, logLoss: sum.loss / n },
    baseline: { name: 'always correct', accuracy: sum.baseHits / n, logLoss: sum.baseLoss / n },
  };
}

/**
 * @param {{pattern: object, label: 0|1}[]} rows label 1 = marked WRONG. Unreviewed decisions are never rows.
 * @returns {null | {weights, bias, featureNames, scale, stats}} null: too few labels to be usable.
 */
export function train(rows, opts = {}) {
  const wrong = rows.filter((r) => r.label).length;
  if (rows.length < MINIMUM.total || wrong < MINIMUM.wrong || wrong === rows.length) return null;
  const families = {};
  for (const row of rows) {
    const family = (families[familyOfPattern(row.pattern)] ??= { total: 0, wrong: 0 });
    family.total += 1;
    family.wrong += row.label;
  }
  return {
    ...fit(rows, opts),
    stats: { n: rows.length, wrong, correct: rows.length - wrong, lambda: opts.lambda ?? 1, families, ...evaluate(rows, opts) },
  };
}

export const predict = (model, pattern) => (model ? probabilityOf(model, featuresOf(pattern)) : null);

const words = (text) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').toLowerCase();
const LABELS = {
  decision: 'the decision was', caseKind: 'the kind of case is', bankId: 'the bank is', scamType: 'the kind of scam is',
  amountBand: 'the amount band is', involvement: 'the involvement estimate is', family: 'the decision family is',
};

export function plainFeature(name) {
  if (name === 'logAmount') return 'a larger amount';
  if (name === 'hasDocument') return 'a rule document was cited';
  if (name.startsWith('sign:')) return `sign: ${words(name.slice(5))}`;
  if (name.startsWith('evidence:')) return `evidence: ${words(name.slice(9))}`;
  const [key, value] = name.split('=');
  return `${LABELS[key] ?? key} ${words(value)}`;
}

/** The three features that move this prediction most, in plain words. */
export function explain(model, pattern) {
  if (!model) return [];
  const x = vectorOf(model.featureNames, model.scale, featuresOf(pattern));
  return model.featureNames
    .map((feature, i) => ({ feature, contribution: model.weights[i] * x[i] }))
    .filter((c) => Math.abs(c.contribution) > 1e-3)
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
    .slice(0, 3)
    .map((c) => ({
      ...c,
      plain: `${c.feature === 'logAmount' ? 'the size of the amount' : plainFeature(c.feature)} ${c.contribution > 0 ? 'raises' : 'lowers'} the risk`,
    }));
}
