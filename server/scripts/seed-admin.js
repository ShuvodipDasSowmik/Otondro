// Creates or updates the admin account from ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME.
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { hashPassword } from '../src/services/password.js';

const email = config.ADMIN_EMAIL?.trim().toLowerCase();
const password = config.ADMIN_PASSWORD;

try {
  if (!email || !password) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD in the root .env, then run seed:admin again.');
    process.exitCode = 1;
  } else if (password.length < 10) {
    console.error('ADMIN_PASSWORD must be at least 10 characters.');
    process.exitCode = 1;
  } else {
    await query(
      `INSERT INTO users (email, password_hash, full_name, role, bank_id, status, approved_at)
       VALUES ($1, $2, $3, 'admin', NULL, 'approved', now())
       ON CONFLICT (lower(email)) DO UPDATE SET
         password_hash = EXCLUDED.password_hash, full_name = EXCLUDED.full_name,
         role = 'admin', bank_id = NULL, status = 'approved', failed_logins = 0, locked_until = NULL`,
      [email, await hashPassword(password), config.ADMIN_NAME],
    );
    console.log('admin account saved');
  }
} catch (err) {
  console.error('seed failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
