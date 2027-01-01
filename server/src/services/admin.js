import { query, withTransaction } from '../db.js';
import { HttpError } from '../middleware/errors.js';

const toOfficer = (r) => ({
  userId: r.id,
  fullName: r.full_name,
  email: r.email,
  jobTitle: r.job_title,
  requestedAt: r.created_at,
  status: r.status,
});

export async function listAdminBanks(bankId = null) {
  const [banks, officers] = await Promise.all([
    query(
      // R-0 is the connection check, not a real run.
      `WITH latest AS (SELECT id FROM runs WHERE run_id <> 'R-0' ORDER BY created_at DESC LIMIT 1)
       SELECT b.id, b.name, b.portal_status, b.approved_at, b.suspended_at,
              (SELECT count(*)::int FROM cases c JOIN latest l ON c.run_pk = l.id
                WHERE c.banks @> ARRAY[b.id]) AS cases_this_run
       FROM banks b WHERE $1::text IS NULL OR b.id = $1 ORDER BY b.id`,
      [bankId],
    ),
    query(
      `SELECT id, bank_id, full_name, email, job_title, status, created_at FROM users
       WHERE role = 'bank_officer' AND ($1::text IS NULL OR bank_id = $1)
       ORDER BY created_at DESC`,
      [bankId],
    ),
  ]);

  return banks.rows.map((b) => {
    const requests = officers.rows.filter((o) => o.bank_id === b.id);
    return {
      id: b.id,
      name: b.name,
      portalStatus: b.portal_status,
      approvedAt: b.approved_at,
      suspendedAt: b.suspended_at,
      officers: requests.filter((o) => o.status === 'approved').length,
      casesThisRun: b.cases_this_run,
      requests: requests.map(toOfficer),
    };
  });
}

// The run the "cases this run" counts refer to (R-0 is the connection check).
export async function latestRunId() {
  const { rows } = await query(
    "SELECT run_id FROM runs WHERE run_id <> 'R-0' ORDER BY created_at DESC LIMIT 1",
  );
  return rows[0]?.run_id ?? null;
}

async function oneBank(bankId) {
  const [bank] = await listAdminBanks(bankId);
  return bank;
}

const bankNotFound = () => new HttpError(404, 'Bank not found', 'NOT_FOUND');

export async function approveBank(bankId, adminId) {
  await withTransaction(async (db) => {
    const { rowCount } = await db.query(
      `UPDATE banks SET portal_status = 'approved', approved_at = now(), suspended_at = NULL, updated_at = now()
       WHERE id = $1`,
      [bankId],
    );
    if (!rowCount) throw bankNotFound();
    await db.query(
      `UPDATE users SET status = 'approved', approved_at = now(), approved_by = $2
       WHERE bank_id = $1 AND role = 'bank_officer' AND status = 'pending'`,
      [bankId, adminId],
    );
  });
  return oneBank(bankId);
}

export async function suspendBank(bankId) {
  const { rowCount } = await query(
    `UPDATE banks SET portal_status = 'suspended', suspended_at = now(), updated_at = now() WHERE id = $1`,
    [bankId],
  );
  if (!rowCount) throw bankNotFound();
  return oneBank(bankId);
}

// status is 'approved' or 'rejected'
export async function setOfficerStatus(userId, status, adminId) {
  const { rows } = await query(
    `UPDATE users SET status = $2::text,
       approved_at = CASE WHEN $2::text = 'approved' THEN now() END,
       approved_by = CASE WHEN $2::text = 'approved' THEN $3::uuid END
     WHERE id = $1 AND role = 'bank_officer'
     RETURNING id, full_name, email, job_title, status, created_at`,
    [userId, status, adminId],
  );
  if (!rows[0]) throw new HttpError(404, 'Officer not found', 'NOT_FOUND');
  return toOfficer(rows[0]);
}
