import { query } from '../db.js';

// The bank list is fixed by the migration, so cache it.
let cache;
export async function listBanks() {
  cache ??= (await query('SELECT id, name FROM banks ORDER BY id')).rows;
  return cache;
}
