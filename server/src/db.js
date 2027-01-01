import pg from 'pg';
import { config } from './config.js';

const url = new URL(config.DATABASE_URL);
const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
// TLS is set explicitly below (verified); drop sslmode so pg does not override or warn.
if (!isLocal) url.searchParams.delete('sslmode');

export const pool = new pg.Pool({
  connectionString: url.toString(),
  ssl: isLocal ? false : { rejectUnauthorized: true },
  max: 5,
  idleTimeoutMillis: 5 * 60_000, // keep connections warm: a new TLS handshake costs ~400 ms
  connectionTimeoutMillis: 10_000,
});

// An idle client dropped by the server must not crash the process.
pool.on('error', (err) => console.error('pg pool error:', err.message));

export const query = (text, params) => pool.query(text, params);

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
