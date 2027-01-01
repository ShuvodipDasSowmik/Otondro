// Officer reviews of AI decisions (O3). Every query is scoped by the officer's bank; nothing waits for a review.
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../middleware/errors.js';
import { ACCOUNT, createRedactor, maskAccount } from './bankPortal.js';
import { buildCaseFile } from './pipeline/caseFile.js';
import { REASON_CODES, effectOf, patternOf } from './pipeline/corrections.js';
import { maskText } from './phoneMask.js';

const WAS_WRONG = {
  SHOULD_NOT_FREEZE: 'the money should not have been frozen', WRONG_ACCOUNT: 'it was the wrong account',
  WRONG_AMOUNT: 'the amount was wrong', MISSED_FREEZE: 'a freeze was missed', TOO_SLOW: 'it was too slow',
  WRONG_RELEASE: 'the freeze should not have been lifted', WRONG_REFUSAL: 'the request should not have been refused',
  WRONG_DOCUMENT: 'it used the wrong rule document', WRONG_OUTCOME: 'the outcome was wrong',
};
const SHOULD_HAVE = {
  FREEZE: 'frozen the money', TEMPORARY_FREEZE: 'placed a temporary freeze', ASK_PROOF: 'asked for more proof',
  WATCH: 'watched the account', RELEASE: 'released the money', KEEP_FREEZE: 'kept the freeze', CLOSE: 'closed the case',
  OTHER: 'done something else',
};

const PREFIXES = { BCB: 'BC-', DOEL: 'DW-', NEON: 'NB-', OHB: 'OH-', SKY: 'SK-' }; // as in migration 001

const note = z.string().trim().max(500).optional();
export const reviewBody = z.discriminatedUnion('verdict', [
  z.object({ verdict: z.literal('CORRECT') }),
  z.object({ verdict: z.literal('WRONG'), reasonCode: z.enum(REASON_CODES), shouldHave: z.enum(Object.keys(SHOULD_HAVE)), note }),
]);

// ---------- Is the database ready? ----------

let ready = false;
async function migrated() {
  if (ready) return true;
  try {
    await query('SELECT verdict, reason_code, should_have, note, document_id, stale FROM corrections LIMIT 0');
    ready = true;
  } catch (err) {
    if (err.code !== '42703') throw err;
  }
  return ready;
}
async function requireMigration() {
  if (!(await migrated())) {
    throw new HttpError(503, 'Reviews are not available yet: database migration 004 is not applied', 'MIGRATION_PENDING');
  }
}

// ---------- Which decisions are about which bank ----------

// One row per AI decision step and bank it is about. $1 = a case id, or NULL for every case.
const ABOUT = `
  WITH decisions AS (
    SELECT s.id, s.case_id, s.data ->> 'bankId' AS step_bank FROM case_steps s
    WHERE s.actor = 'ai' AND s.data ? 'factorsFor' AND ($1::uuid IS NULL OR s.case_id = $1::uuid)
  ), about AS (
    SELECT d.id AS step_id, d.case_id, d.step_bank AS bank_id FROM decisions d
    JOIN cases c ON c.id = d.case_id AND d.step_bank = ANY(c.banks)
    UNION
    SELECT d.id, d.case_id, x.bank_id FROM decisions d
    JOIN cases c ON c.id = d.case_id
    CROSS JOIN LATERAL (
      SELECT f.bank_id FROM freezes f WHERE f.case_id = c.id
      UNION SELECT m.bank_id FROM case_messages m WHERE m.case_id = c.id
      UNION SELECT a ->> 'bankId' FROM jsonb_array_elements(COALESCE(to_jsonb(c) #> '{investigation,trace,accounts}', '[]')) a
      UNION SELECT b.id FROM banks b WHERE starts_with(to_jsonb(c) #>> '{investigation,trace,releaseTarget,accountId}', b.account_prefix)
    ) x
    WHERE d.step_bank IS NULL AND x.bank_id = ANY(c.banks)
  )`;

// ---------- On the case page ----------

const NOT_REVIEWED = { verdict: null, reasonCode: null, shouldHave: null, note: null };

/** Adds `review` to every decision step of a case detail that this bank already may see. */
export async function withReviews(bankId, caseId, view) {
  const ok = await migrated();
  const { rows } = await query(
    `SELECT s.id::int AS id,
       EXISTS (${ABOUT} SELECT 1 FROM about a WHERE a.step_id = s.id AND a.bank_id = $2) AS mine,
       (SELECT to_jsonb(r) FROM corrections r WHERE r.step_id = s.id) AS review
     FROM case_steps s WHERE s.case_id = $1::uuid AND s.actor = 'ai' AND s.data ? 'factorsFor'`,
    [caseId, bankId],
  );
  const byStep = new Map(rows.map(({ id, mine, review }) => {
    const own = ok && review?.bank_id === bankId && review.verdict;
    return [id, {
      ...(own
        ? { verdict: review.verdict, reasonCode: review.reason_code, shouldHave: review.should_have, note: review.note }
        : NOT_REVIEWED),
      reviewable: ok && mine && (!review?.verdict || review.bank_id === bankId),
    }];
  }));
  return { ...view, steps: view.steps.map((s) => (byStep.has(s.id) ? { ...s, review: byStep.get(s.id) } : s)) };
}

// ---------- Saving a review ----------

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Phone numbers, account ids and the callers' names never reach the correction.
function maskNote(text, callers) {
  if (!text) return null;
  let out = maskText(text).replace(new RegExp(ACCOUNT.source, 'gi'), (id) => maskAccount(id.toUpperCase()));
  const names = callers.flatMap((c) => [c.name, ...(c.name ?? '').split(/\s+/)]).filter((n) => n?.length > 2);
  for (const name of names.sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{M}])${escape(name)}(?![\\p{L}\\p{M}])`, 'giu'), '[name]');
  }
  return out;
}

const sentence = ({ verdict, reasonCode, shouldHave, note: text }, decision) => {
  if (verdict === 'CORRECT') return `An officer marked the ${decision} decision correct.`;
  const base = `An officer marked a ${decision} decision wrong: ${WAS_WRONG[reasonCode]}. It should have ${SHOULD_HAVE[shouldHave]}.`;
  return text ? `${base} Note: ${text}` : base;
};

export async function saveReview({ bankId, officerId, caseId, stepId, verdict, reasonCode = null, shouldHave = null, note: raw }) {
  await requireMigration();
  const { rows } = await query(
    `${ABOUT} SELECT s.title AS decision, s.document_id, s.data ->> 'bankId' AS step_bank
     FROM about a JOIN case_steps s ON s.id = a.step_id WHERE a.step_id = $2 AND a.bank_id = $3`,
    [caseId, stepId, bankId],
  );
  const step = rows[0];
  if (!step) throw new HttpError(404, 'Decision not found', 'NOT_FOUND');

  const file = await buildCaseFile(caseId);
  const text = verdict === 'WRONG' ? maskNote(raw, file.callers) : null;
  // Was it about this bank's account, or only about its customer's report?
  const release = file.kind === 'RELEASE_REQUEST' ? file.releaseTarget?.accountId : null;
  const holder = file.holders.find((h) => (release ? h.accountId === release : true) && h.bankId === bankId);
  const own = step.step_bank === bankId || holder || file.freezes.some((f) => f.accountId.startsWith(PREFIXES[bankId]));
  const pattern = {
    ...patternOf(file, step.decision, { accountId: release ?? holder?.accountId, bankId, documentId: step.document_id }),
    side: own ? 'account' : 'caller',
  };

  const saved = await query(
    `INSERT INTO corrections
       (case_id, step_id, bank_id, officer_id, reason, kind, fingerprint, verdict, reason_code, should_have, note, document_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12)
     ON CONFLICT (step_id) WHERE step_id IS NOT NULL DO UPDATE SET
       officer_id = EXCLUDED.officer_id, reason = EXCLUDED.reason, kind = EXCLUDED.kind, fingerprint = EXCLUDED.fingerprint,
       verdict = EXCLUDED.verdict, reason_code = EXCLUDED.reason_code, should_have = EXCLUDED.should_have,
       note = EXCLUDED.note, document_id = EXCLUDED.document_id, stale = false, created_at = now()
     WHERE corrections.bank_id = EXCLUDED.bank_id
     RETURNING id`,
    [
      caseId, stepId, bankId, officerId, sentence({ verdict, reasonCode, shouldHave, note: text }, step.decision),
      reasonCode ?? 'CORRECT', JSON.stringify(pattern), verdict, reasonCode, shouldHave, text, step.document_id,
    ],
  );
  if (!saved.rows[0]) throw new HttpError(409, 'Another bank already reviewed this decision', 'ALREADY_REVIEWED');
  const correction = verdict === 'WRONG' ? (await listCorrections(bankId, saved.rows[0].id))[0] : null;
  return { review: { verdict, reasonCode, shouldHave, note: text, reviewable: true }, correction };
}

// ---------- Lists and counts ----------

// A correction is stale once its library document was replaced or withdrawn, marked or not.
const STALE = `(r.stale OR EXISTS (SELECT 1 FROM documents d
  WHERE d.id = r.document_id AND d.run_pk IS NULL AND d.status IN ('replaced', 'withdrawn')))`;

export async function listCorrections(bankId, id = null) {
  await requireMigration();
  const { rows } = await query(
    `SELECT r.id, r.case_id AS "caseId", c.city_case_id AS "cityCaseId", u.run_id AS "runId", c.title AS "caseTitle",
       r.step_id::int AS "stepId", r.fingerprint ->> 'decision' AS decision, r.reason_code AS "reasonCode",
       r.should_have AS "shouldHave", r.note, r.reason, r.document_id AS "documentId",
       cardinality(r.applied_in) AS "appliedCount", ${STALE} AS stale, r.created_at AS "createdAt"
     FROM corrections r JOIN cases c ON c.id = r.case_id JOIN runs u ON u.id = c.run_pk
     WHERE r.bank_id = $1 AND r.verdict = 'WRONG' AND ($2::uuid IS NULL OR r.id = $2::uuid)
     ORDER BY r.created_at DESC LIMIT 500`,
    [bankId, id],
  );
  if (!rows.length) return [];
  const [{ rows: banks }, { rows: people }] = await Promise.all([
    query('SELECT id, name, account_prefix FROM banks'),
    query('SELECT case_id, customer_name AS name, bank_id AS "bankId" FROM case_messages WHERE case_id = ANY($1::uuid[])',
      [rows.map((r) => r.caseId)]),
  ]);
  return rows.map((row) => {
    const redact = createRedactor({ bankId, banks, people: people.filter((p) => p.case_id === row.caseId) });
    return { ...row, caseTitle: redact.text(row.caseTitle), effect: effectOf(row.reasonCode) };
  });
}

const targets = () => ({
  reviewed: config.REVIEW_TARGET_REVIEWED, wrong: config.REVIEW_TARGET_WRONG, label: 'planning estimate, not a guarantee',
});

// decisions: [{verdict, reason_code}]; corrections: [{applied, stale}]
function countsOf(decisions, corrections) {
  const of = (verdict) => decisions.filter((d) => d.verdict === verdict);
  const correct = of('CORRECT').length;
  const wrong = of('WRONG');
  const wrongByReason = {};
  for (const { reason_code: code } of wrong) wrongByReason[code] = (wrongByReason[code] ?? 0) + 1;
  return {
    decisions: decisions.length,
    reviewed: correct + wrong.length,
    correct,
    wrong: wrong.length,
    notReviewed: decisions.length - correct - wrong.length,
    wrongByReason,
    appliedCount: corrections.reduce((sum, c) => sum + c.applied, 0),
    staleCount: corrections.filter((c) => c.stale).length,
  };
}

async function reviewData() {
  await requireMigration();
  const [decisions, corrections] = await Promise.all([
    query(
      `${ABOUT} SELECT a.step_id::int AS step_id, a.bank_id, r.verdict, r.reason_code, r.bank_id AS reviewer
       FROM about a LEFT JOIN corrections r ON r.step_id = a.step_id`,
      [null],
    ),
    query(`SELECT r.bank_id, cardinality(r.applied_in) AS applied, ${STALE} AS stale FROM corrections r WHERE r.verdict = 'WRONG'`),
  ]);
  return { decisions: decisions.rows, corrections: corrections.rows };
}

// A decision that another bank reviewed is not this bank's to count.
const countsFor = (bankId, { decisions, corrections }) =>
  countsOf(
    decisions.filter((d) => d.bank_id === bankId && (!d.verdict || d.reviewer === bankId)),
    corrections.filter((c) => c.bank_id === bankId),
  );

export async function bankSummary(bankId) {
  return { bankId, ...countsFor(bankId, await reviewData()), targets: targets() };
}

export async function adminSummary() {
  const data = await reviewData();
  const { rows: banks } = await query('SELECT id, name FROM banks ORDER BY id');
  const once = [...new Map(data.decisions.map((d) => [d.step_id, d])).values()];
  return {
    totals: countsOf(once, data.corrections),
    banks: banks.map(({ id, name }) => ({ bankId: id, name, ...countsFor(id, data) })),
    targets: targets(),
  };
}
