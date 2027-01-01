// Applies db/migrations/*.sql in order, once each. Never drops or truncates anything.
import { readdir, readFile } from 'node:fs/promises';
import { pool, query, withTransaction } from '../src/db.js';

const dir = new URL('./migrations/', import.meta.url);

const listTables = async () =>
  (await query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows.map(
    (r) => r.tablename,
  );

async function main() {
  const before = await listTables();
  const applied = before.includes('schema_migrations')
    ? new Set((await query('SELECT name FROM schema_migrations')).rows.map((r) => r.name))
    : new Set();

  const untracked = before.filter((t) => t !== 'schema_migrations');
  if (applied.size === 0 && untracked.length > 0) {
    console.error(
      `STOPPED: the database already has tables that no migration tracks: ${untracked.join(', ')}. Nothing was changed.`,
    );
    process.exitCode = 1;
    return;
  }

  await query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  );

  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const pending = files.filter((f) => !applied.has(f));
  for (const name of pending) {
    const sql = await readFile(new URL(name, dir), 'utf8');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    });
    console.log(`applied ${name}`);
  }

  const created = (await listTables()).filter((t) => !before.includes(t));
  console.log(pending.length ? `tables created: ${created.join(', ')}` : 'nothing to apply');
}

try {
  await main();
} catch (err) {
  console.error('migration failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
