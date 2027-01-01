// The case folder: what we did, when, why, with which proof, and what it cost (R24 to R27).
// Every free text is masked here, so no phone number reaches the database (O4).
import { query, withTransaction } from '../db.js';
import { cityNow } from './cityClock.js';
import { costUsd } from './llmCosts.js';
import { maskPhones, maskText } from './phoneMask.js';

const mask = (text) => (text == null ? null : maskText(String(text)));

async function runOfCase(caseId, db) {
  const { rows } = await db.query('SELECT run_pk FROM cases WHERE id = $1', [caseId]);
  if (!rows[0]) throw new Error(`No case ${caseId}`);
  return rows[0].run_pk;
}

const pool = { query };

// ---------- Cases ----------
export async function createCase({ runPk, cityCaseId, title, kind, banks = [] }) {
  const { rows } = await query(
    `INSERT INTO cases (run_pk, city_case_id, title, kind, banks, opened_city_at) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (run_pk, city_case_id) DO UPDATE SET updated_at = now()
     RETURNING *, xmax = 0 AS created`,
    [runPk, cityCaseId, mask(title), kind ?? null, banks, cityNow(runPk)],
  );
  return rows[0];
}

const union = (column, param) => `ARRAY(SELECT DISTINCT unnest(${column} || ${param}::text[]) ORDER BY 1)`;

// Fields left out stay as they are. Banks, flags and doubts are added to what is there.
export async function updateCase(
  caseId,
  { title, summary, kind, amountAtStake, addBanks = [], addFlags = [], addUnsureAbout = [] },
  db = pool,
) {
  await db.query(
    `UPDATE cases SET
       title = COALESCE($2, title), summary = COALESCE($3, summary), kind = COALESCE($4, kind),
       amount_at_stake = COALESCE($5, amount_at_stake),
       banks = ${union('banks', '$6')}, flags = ${union('flags', '$7')}, unsure_about = ${union('unsure_about', '$8')},
       updated_at = now()
     WHERE id = $1`,
    [caseId, mask(title), mask(summary), kind ?? null, amountAtStake ?? null, addBanks, addFlags, addUnsureAbout.map(mask)],
  );
}

// ---------- Timeline ----------
// bankId: the bank whose own details this step holds, so the portal can hide it from the other banks (R40).
export async function addStep(
  caseId,
  { actor, title, detail, result, evidenceIds = [], documentId, confidence, unsure = false, bankId, data, cityAt },
  db = pool,
) {
  const at = cityAt ?? cityNow(await runOfCase(caseId, db));
  const extra = data || bankId ? JSON.stringify(maskPhones({ ...data, ...(bankId && { bankId }) })) : null;
  const { rows } = await db.query(
    `INSERT INTO case_steps
       (case_id, city_at, actor, title, detail, result, evidence_ids, document_id, confidence, unsure, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb) RETURNING id`,
    [
      caseId, at, actor, mask(title), mask(detail), mask(result),
      evidenceIds, documentId ?? null, confidence ?? null, unsure, extra,
    ],
  );
  return rows[0].id;
}

export function recordDecision(
  caseId,
  { action, reason, confidence, documentId, evidenceIds, factorsFor = [], factorsAgainst = [], unsureAbout = [], bankId },
) {
  const unsure = unsureAbout.length > 0;
  return withTransaction(async (db) => {
    const stepId = await addStep(
      caseId,
      {
        actor: 'ai',
        title: action,
        detail: reason,
        confidence,
        documentId,
        evidenceIds,
        unsure,
        bankId,
        data: { factorsFor, factorsAgainst, unsureAbout },
      },
      db,
    );
    if (unsure) await updateCase(caseId, { addFlags: ['unsure'], addUnsureAbout: unsureAbout }, db);
    return stepId;
  });
}

// ---------- LLM cost ----------
const addCost = (db, caseId, usd) =>
  db.query('UPDATE cases SET cost_usd = cost_usd + $2, updated_at = now() WHERE id = $1', [caseId, usd]);

export function recordLlmCall({ runPk, caseId, stage, model, tokensIn = 0, tokensOut = 0, latencyMs, ok = true }) {
  const usd = costUsd(model, tokensIn, tokensOut);
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO llm_calls (run_pk, case_id, stage, model, tokens_in, tokens_out, usd, latency_ms, ok)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [runPk ?? null, caseId ?? null, stage, model, tokensIn, tokensOut, usd, latencyMs ?? null, ok],
    );
    if (caseId) await addCost(db, caseId, usd);
    return { id: rows[0].id, usd };
  });
}

// A message is read before its case exists. This moves the cost of that reading to the case, once.
export function attachLlmCalls(ids, caseId) {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `WITH moved AS (UPDATE llm_calls SET case_id = $2 WHERE id = ANY($1::bigint[]) AND case_id IS NULL RETURNING usd)
       SELECT COALESCE(sum(usd), 0) AS usd FROM moved`,
      [ids, caseId],
    );
    await addCost(db, caseId, rows[0].usd);
  });
}

// ---------- Failures ----------
export async function recordFailure({ runPk, caseId, kind, bankId, detail }) {
  await query(
    `INSERT INTO failures (run_pk, case_id, kind, bank_id, detail, city_at)
     VALUES ($1, $2, $3, (SELECT id FROM banks WHERE id = $4), $5, $6)`,
    [runPk, caseId ?? null, kind, bankId ?? null, mask(detail), cityNow(runPk)],
  );
}

export async function resolveFailures({ runPk, caseId, kind, bankId }) {
  await query(
    `UPDATE failures SET recovered = true, recovered_at = now()
     WHERE run_pk = $1 AND kind = $2 AND NOT recovered
       AND ($3::uuid IS NULL OR case_id = $3) AND ($4::text IS NULL OR bank_id = $4)`,
    [runPk, kind, caseId ?? null, bankId ?? null],
  );
}
