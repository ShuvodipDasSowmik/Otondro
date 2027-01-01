import { config } from '../config.js';
import { query } from '../db.js';
import { cityFingerprint } from './cityFp.js';
import { connectBank } from './cityClient.js';
import { maskPhones, maskText } from './phoneMask.js';

const cityFp = cityFingerprint(config.CITY_URL, config.CITY_KEY);

// Kinds that need nothing beyond what happens here. The rest stay 'new' for the next module.
const HANDLED_ON_STORE = new Set(['CONNECTION_CHECK', 'RUN_STARTED', 'RUN_ENDED']);
const RUN_STATUS = { RUN_STARTED: 'RUNNING', RUN_ENDED: 'ENDED' };

const initialStatus = (kind) => {
  if (HANDLED_ON_STORE.has(kind)) return 'done';
  return kind === 'BANK_JOINED' ? 'processing' : 'new';
};

// One round trip: upsert the run, insert the event. Returns null for a duplicate (run, n).
export async function storeEvent(event) {
  const started = event.kind === 'RUN_STARTED';
  const { rows } = await query(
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
     INSERT INTO events (run_pk, n, kind, city_at, payload, status, processed_at)
     SELECT id, $8::int, $9, $10, $11::jsonb, $12::text, CASE WHEN $12::text = 'done' THEN now() END FROM run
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
      JSON.stringify(maskPhones(event)),
      initialStatus(event.kind),
    ],
  );
  return rows[0] ?? null;
}

async function joinBank(event, runPk) {
  const { bank, token } = event;
  if (!bank || !token) throw new Error('BANK_JOINED without bank or token');
  await query(
    `INSERT INTO run_banks (run_pk, bank_id, token) VALUES ($1, $2, $3)
     ON CONFLICT (run_pk, bank_id) DO UPDATE SET token = EXCLUDED.token, connected = false, joined_at = now()`,
    [runPk, bank, token],
  );
  await connectBank(event.run_id, bank, token);
  await query('UPDATE run_banks SET connected = true WHERE run_pk = $1 AND bank_id = $2', [runPk, bank]);
}

// Runs after the 200 has been sent, so nothing here may throw.
export async function processEvent(event, { id, run_pk: runPk }) {
  if (event.kind !== 'BANK_JOINED') return;
  try {
    await joinBank(event, runPk);
    await query("UPDATE events SET status = 'done', attempts = 1, processed_at = now() WHERE id = $1", [id]);
  } catch (err) {
    const detail = maskText(`${err.code ?? 'ERROR'}: ${err.message}`);
    console.error(`event ${event.run_id}#${event.n} BANK_JOINED failed: ${detail}`);
    try {
      await query(
        "UPDATE events SET status = 'failed', attempts = 1, error = $2, processed_at = now() WHERE id = $1",
        [id, detail],
      );
      await query(
        `INSERT INTO failures (run_pk, kind, bank_id, detail, city_at)
         VALUES ($1, $2, (SELECT id FROM banks WHERE id = $3), $4, $5)`,
        [runPk, err.status >= 500 ? 'city_5xx' : 'bank_connect', event.bank ?? null, detail, event.at ?? null],
      );
    } catch (dbErr) {
      console.error('could not record failure:', dbErr.message);
    }
  }
}
