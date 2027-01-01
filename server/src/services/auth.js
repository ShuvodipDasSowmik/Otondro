import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { HttpError } from '../middleware/errors.js';
import { computeAccess } from './access.js';
import { hashPassword, verifyPassword } from './password.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 10;

// Compared against when the email is unknown, so timing does not reveal accounts.
const dummyHash = await hashPassword('dummy-password-for-timing');

const USER_SELECT = `
  SELECT u.id, u.email, u.full_name, u.job_title, u.role, u.status, u.password_hash,
         u.locked_until > now() AS locked, u.created_at,
         b.id AS bank_id, b.name AS bank_name, b.portal_status, b.suspended_at
  FROM users u LEFT JOIN banks b ON b.id = u.bank_id`;

export function toUser(row) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    jobTitle: row.job_title,
    role: row.role,
    status: row.status,
    requestedAt: row.created_at ?? null,
    bank: row.bank_id
      ? { id: row.bank_id, name: row.bank_name, portalStatus: row.portal_status, suspendedAt: row.suspended_at ?? null }
      : null,
    access: computeAccess({ role: row.role, status: row.status, portalStatus: row.portal_status }),
  };
}

export async function findUserById(id) {
  const { rows } = await query(`${USER_SELECT} WHERE u.id = $1`, [id]);
  return rows[0] ? toUser(rows[0]) : null;
}

const locked = () =>
  new HttpError(423, `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes`, 'ACCOUNT_LOCKED');
const badCredentials = () => new HttpError(401, 'Email or password is incorrect', 'INVALID_CREDENTIALS');

export async function login({ email, password, portal }) {
  const { rows } = await query(`${USER_SELECT} WHERE lower(u.email) = $1`, [email]);
  const row = rows[0];
  const passwordOk = await verifyPassword(password, row?.password_hash ?? dummyHash);
  if (!row) throw badCredentials();
  if (row.locked) throw locked();

  const portalRole = portal === 'admin' ? 'admin' : 'bank_officer';
  if (!passwordOk || row.role !== portalRole) {
    // One statement, so parallel guesses cannot skip the lock.
    const { rows: after } = await query(
      `UPDATE users SET
         failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
         locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
       WHERE id = $1
       RETURNING locked_until > now() AS locked`,
      [row.id, MAX_FAILED_LOGINS, LOCK_MINUTES],
    );
    throw after[0]?.locked ? locked() : badCredentials();
  }

  await query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [row.id]);
  return toUser(row);
}

export async function signup({ bankId, fullName, jobTitle, email, password }) {
  const passwordHash = await hashPassword(password);
  try {
    const id = await withTransaction(async (db) => {
      const bank = await db.query('SELECT id FROM banks WHERE id = $1 FOR UPDATE', [bankId]);
      if (!bank.rowCount) throw new HttpError(400, 'bankId: unknown bank', 'VALIDATION');
      const { rows } = await db.query(
        `INSERT INTO users (email, password_hash, full_name, job_title, role, bank_id, status)
         VALUES ($1, $2, $3, $4, 'bank_officer', $5, 'pending') RETURNING id`,
        [email, passwordHash, fullName, jobTitle || null, bankId],
      );
      await db.query(
        "UPDATE banks SET portal_status = 'pending', updated_at = now() WHERE id = $1 AND portal_status = 'none'",
        [bankId],
      );
      return rows[0].id;
    });
    return findUserById(id);
  } catch (err) {
    if (err.code === '23505') {
      throw new HttpError(409, 'An account with this email already exists', 'ACCOUNT_EXISTS');
    }
    throw err;
  }
}

export const signAccessToken = (user) =>
  jwt.sign({ sub: user.id }, config.ACCESS_TOKEN_SECRET, { expiresIn: '15m' });

export const signRefreshToken = (user, remember) =>
  jwt.sign({ sub: user.id, remember }, config.REFRESH_TOKEN_SECRET, {
    expiresIn: remember ? '30d' : '1d',
  });

function verify(token, secret) {
  try {
    return jwt.verify(token, secret, { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Session expired or invalid', 'TOKEN_INVALID');
  }
}

export const verifyAccessToken = (token) => verify(token, config.ACCESS_TOKEN_SECRET);
export const verifyRefreshToken = (token) => verify(token, config.REFRESH_TOKEN_SECRET);
