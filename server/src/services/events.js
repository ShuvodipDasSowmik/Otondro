// Saves city events. The worker (eventWorker.js) handles them afterwards.
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { cityFingerprint } from './cityFp.js';
import { maskPhones } from './phoneMask.js';

// Our runs: same city address and key. Another team member's runs in the same database are not ours to handle.
export const cityFp = cityFingerprint(config.CITY_URL, config.CITY_KEY);

const RUN_STATUS = { RUN_STARTED: 'RUNNING', RUN_ENDED: 'ENDED' };

// One round trip: upsert the run, insert the event. Returns null for a duplicate (run, n).
async function insertEvent(event, db) {
  const started = event.kind === 'RUN_STARTED';
  const { token, ...payload } = event; // a bank's token is a secret: it only goes to run_banks
  const { rows } = await db.query(
    `WITH run AS (
       INSERT INTO runs (city_fp, source, run_id, status, starts_at, ends_at, seconds_per_minute, last_n, ended_at)
       VALUES ($1, $2, $3, $4::text, $5, $6, $7, $8::int, CASE WHEN $4::text = 'ENDED' THEN now() END)
       ON CONFLICT (city_fp, run_id) DO UPDATE SET
         status = CASE WHEN runs.status = 'ENDED' OR EXCLUDED.status = 'JOINING' THEN runs.status ELSE EXCLUDED.status END,
         starts_at = COALESCE(EXCLUDED.starts_at, runs.starts_at),
         ends_at = COALESCE(EXCLUDED.ends_at, runs.ends_at),
         seconds_per_minute = COALESCE(EXCLUDED.seconds_per_minute, runs.seconds_per_minute),
         ended_at = COALESCE(runs.ended_at, EXCLUDED.ended_at),
         last_n = GREATEST(runs.last_n, EXCLUDED.last_n)
       RETURNING id
     )
     INSERT INTO events (run_pk, n, kind, city_at, payload)
     SELECT id, $8::int, $9, $10, $11::jsonb FROM run
     ON CONFLICT (run_pk, n) DO NOTHING
     RETURNING id, run_pk`,
    [
      cityFp,
      config.CITY_SOURCE,
      event.run_id,
      RUN_STATUS[event.kind] ?? 'JOINING',
      started ? (event.starts_at ?? null) : null,
      started ? (event.ends_at ?? null) : null,
      started ? (event.seconds_per_minute ?? null) : null,
      event.n,
      event.kind,
      event.at ?? null,
      JSON.stringify(maskPhones(payload)),
    ],
  );
  return rows[0] ?? null;
}

// Run ids start again at R-1 in a new city container (R6). A token is valid for one run only, so a different
// token for the same bank means a new run. The old run keeps all its records under another fingerprint.
async function archiveIfNewRun({ run_id: runId, bank, token }, db) {
  const { rows } = await db.query(
    'SELECT id, status FROM runs WHERE city_fp = $1 AND run_id = $2 FOR UPDATE',
    [cityFp, runId],
  );
  if (!rows[0]) return;
  const { id, status } = rows[0];
  const joined = await db.query('SELECT token FROM run_banks WHERE run_pk = $1 AND bank_id = $2', [id, bank]);
  const isNewRun = joined.rows[0] ? joined.rows[0].token !== token : status === 'ENDED';
  if (!isNewRun) return;
  await db.query(
    `UPDATE runs SET city_fp = city_fp || ':old:' || id, status = 'ENDED', ended_at = COALESCE(ended_at, now()) WHERE id = $1`,
    [id],
  );
}

export function storeEvent(event) {
  if (event.kind !== 'BANK_JOINED') return insertEvent(event, { query });
  return withTransaction(async (db) => {
    await archiveIfNewRun(event, db);
    const stored = await insertEvent(event, db);
    if (stored) {
      await db.query(
        `INSERT INTO run_banks (run_pk, bank_id, token) VALUES ($1, $2, $3)
         ON CONFLICT (run_pk, bank_id) DO UPDATE SET token = EXCLUDED.token, connected = false, joined_at = now()`,
        [stored.run_pk, event.bank, event.token],
      );
    }
    return stored;
  });
}
