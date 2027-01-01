// O3, phase 3: the shadow model (shadowModel.js) next to the database.
// It may only watch: nothing it returns reaches a decision. Decisions are logged only when SHADOW_MODEL=on.
import { config } from '../../config.js';
import { query } from '../../db.js';
import { MINIMUM, explain, familyOfPattern, plainFeature, predict as probability, train } from './shadowModel.js';

const CACHE_MS = 60_000;
const NO_TABLE = '42P01'; // migration 005 not applied
const NO_COLUMN = '42703'; // migration 004 not applied

let cache = null; // { at, model }
let warned = false;

function pending() {
  if (!warned) console.warn('shadow model: database migration 005 is not applied, nothing is logged');
  warned = true;
}

async function latestModel() {
  const { rows } = await query(
    'SELECT id, trained_at, params, stats FROM shadow_models ORDER BY trained_at DESC LIMIT 1',
  );
  const row = rows[0];
  return row ? { ...row.params, id: row.id, trainedAt: row.trained_at, stats: row.stats } : null;
}

async function cachedModel() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.model;
  let model = null;
  try {
    model = await latestModel();
  } catch (err) {
    if (err.code !== NO_TABLE) throw err;
    pending();
  }
  cache = { at: Date.now(), model };
  return model;
}

/** @returns {Promise<null | {probability, explanation, modelId}>} how likely an officer would call this decision wrong. */
export async function predict(pattern) {
  const model = await cachedModel();
  if (!model) return null;
  return { probability: probability(model, pattern), explanation: explain(model, pattern), modelId: model.id };
}

/** Called after each decision, not awaited. Logs the prediction next to the decision's pattern. */
export async function observe(pattern, decision, { caseId = null } = {}) {
  if (config.SHADOW_MODEL !== 'on') return;
  const result = await predict(pattern);
  if (!result) return;
  await query(
    'INSERT INTO shadow_predictions (case_id, family, probability, model_id, pattern) VALUES ($1, $2, $3, $4, $5::jsonb)',
    [caseId, familyOfPattern(pattern), result.probability, result.modelId, JSON.stringify(pattern)],
  );
}

/** The newest stored model trained on `source`, or null. */
export async function findModel(source) {
  const { rows } = await query(
    "SELECT id, trained_at FROM shadow_models WHERE stats->>'source' = $1 ORDER BY trained_at DESC LIMIT 1",
    [source],
  );
  return rows[0] ? { modelId: rows[0].id, trainedAt: rows[0].trained_at, source } : null;
}

/** Stores a trained model as the one in use. `source` says what it was trained on (shown wherever it is used). */
export async function saveModel(model, source) {
  const { stats, ...params } = model;
  const { rows } = await query(
    "INSERT INTO shadow_models (family, params, stats) VALUES ('all', $1::jsonb, $2::jsonb) RETURNING id, trained_at",
    [JSON.stringify(params), JSON.stringify({ ...stats, source })],
  );
  cache = null;
  return { modelId: rows[0].id, trainedAt: rows[0].trained_at, source };
}

// ---------- Labels and training ----------

// Only reviewed decisions are labels, and only while their rule document still stands (as in services/reviews.js).
async function labelledRows() {
  const { rows } = await query(
    `SELECT r.verdict, r.fingerprint AS pattern FROM corrections r
     WHERE r.verdict IS NOT NULL AND r.fingerprint IS NOT NULL AND NOT r.stale
       AND NOT EXISTS (SELECT 1 FROM documents d
         WHERE d.id = r.document_id AND d.run_pk IS NULL AND d.status IN ('replaced', 'withdrawn'))
     ORDER BY r.created_at, r.id`,
  );
  return rows.map((r) => ({ pattern: r.pattern, label: r.verdict === 'WRONG' ? 1 : 0 }));
}

const countsOf = (rows) => ({ total: rows.length, wrong: rows.filter((r) => r.label).length });

/**
 * Trains on the reviewed decisions and stores the model. Too few labels store nothing.
 * @returns {Promise<{status: 'trained'|'insufficient_data'|'migration_pending', labels?, stats?, modelId?, migration?}>}
 */
export async function trainShadowModel() {
  let rows;
  try {
    rows = await labelledRows();
  } catch (err) {
    if (err.code === NO_COLUMN) return { status: 'migration_pending', migration: '004' };
    throw err;
  }
  const labels = countsOf(rows);
  const model = train(rows);
  try {
    if (!model) {
      await query('SELECT 1 FROM shadow_models LIMIT 0');
      return { status: 'insufficient_data', labels };
    }
    const { stats, ...params } = model;
    const saved = await query(
      "INSERT INTO shadow_models (family, params, stats) VALUES ('all', $1::jsonb, $2::jsonb) RETURNING id",
      [JSON.stringify(params), JSON.stringify(stats)],
    );
    cache = null;
    return { status: 'trained', labels, stats, modelId: saved.rows[0].id };
  } catch (err) {
    if (err.code !== NO_TABLE) throw err;
    return { status: 'migration_pending', migration: '005', labels, stats: model?.stats ?? null };
  }
}

// ---------- For the admin screen (read only) ----------

export async function shadowReport() {
  let rows = [];
  let model = null;
  let recent = [];
  let migrated = true;
  try {
    rows = await labelledRows();
  } catch (err) {
    if (err.code !== NO_COLUMN) throw err;
    migrated = false;
  }
  try {
    model = await latestModel();
    recent = (await query(
      `SELECT id::int AS id, created_at AS "createdAt", case_id AS "caseId", step_id::int AS "stepId", family,
              probability, pattern ->> 'decision' AS decision
       FROM shadow_predictions ORDER BY id DESC LIMIT 20`,
    )).rows;
  } catch (err) {
    if (err.code !== NO_TABLE) throw err;
    migrated = false;
  }
  const labels = countsOf(rows);
  return {
    status: !migrated ? 'migration_pending' : model ? 'trained' : 'insufficient_data',
    enabled: config.SHADOW_MODEL === 'on',
    trainable: labels.total >= MINIMUM.total && labels.wrong >= MINIMUM.wrong && labels.wrong < labels.total,
    minimum: MINIMUM,
    labels,
    trainedAt: model?.trainedAt ?? null,
    modelId: model?.id ?? null,
    stats: model?.stats ?? null,
    topWeights: (model?.featureNames ?? [])
      .map((feature, i) => ({ feature, weight: model.weights[i], plain: plainFeature(feature) }))
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
      .slice(0, 10),
    recentPredictions: recent,
  };
}
