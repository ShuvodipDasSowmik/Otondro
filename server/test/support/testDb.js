import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const db = await PGlite.create({ extensions: { pgcrypto } });
const migrations = new URL('../../db/migrations/', import.meta.url);
for (const name of readdirSync(migrations).sort()) await db.exec(readFileSync(new URL(name, migrations), 'utf8'));

const run = async (client, text, params) => {
  const { rows, affectedRows } = await client.query(text, params);
  return { rows, rowCount: rows.length || affectedRows || 0 };
};

export const query = (text, params) => run(db, text, params);
export const withTransaction = (fn) => db.transaction((tx) => fn({ query: (text, params) => run(tx, text, params) }));
export const pool = { end: () => db.close() };
