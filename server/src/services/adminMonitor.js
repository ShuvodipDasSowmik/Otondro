// Admin monitoring (F17): what the system is doing, what failed, what it costs.
import { config } from '../config.js';
import { query } from '../db.js';
import { cityGet } from './cityClient.js';
import { cityNow } from './cityClock.js';

export { shadowReport as shadowModel } from './pipeline/shadow.js';

const TEST_TIMEOUT_MS = 8000; // below the client's 10 s, whatever the city client is still retrying
const RECENT_FAILURES = 30;

// `filter` comes from bankPortal.parseRunFilter. R-0 is the connection check, not a real run.
// Returns { all, pk, runId }: pk is null for "all" and when there is no such run.
async function resolveRun(filter) {
  if (filter.mode === 'all') return { all: true, pk: null, runId: null };
  const byId = filter.mode === 'run';
  const { rows } = await query(
    `SELECT id, run_id FROM runs WHERE run_id ${byId ? '=' : '<>'} $1 ORDER BY created_at DESC LIMIT 1`,
    [byId ? filter.runId : 'R-0'],
  );
  return { all: false, pk: rows[0]?.id ?? null, runId: rows[0]?.run_id ?? null };
}

// ---------- Activity ----------
// $1 = all runs, $2 = run pk. Failures without a run (document preparation) always show.
const FAILURES = `
  SELECT f.id::int AS id, f.kind, f.bank_id AS "bankId", f.detail, f.city_at AS "cityAt", f.created_at AS since,
         r.run_id AS "runId", f.case_id AS "caseId", f.recovered, f.recovered_at AS "recoveredAt"
  FROM failures f LEFT JOIN runs r ON r.id = f.run_pk
  WHERE ($1::boolean OR f.run_pk = $2::uuid OR f.run_pk IS NULL)`;

const openShape = ({ recovered, recoveredAt, ...failure }) => failure;

export async function activity(filter, limit) {
  const run = await resolveRun(filter);
  const params = [run.all, run.pk];
  const [feed, open, recent] = await Promise.all([
    query(
      `SELECT s.id::int AS id, s.created_at AS at, s.city_at AS "cityAt", r.run_id AS "runId", s.case_id AS "caseId",
              c.city_case_id AS "cityCaseId", c.banks, s.actor, s.title, s.result
       FROM case_steps s JOIN cases c ON c.id = s.case_id JOIN runs r ON r.id = c.run_pk
       WHERE $1::boolean OR c.run_pk = $2::uuid
       ORDER BY s.id DESC LIMIT $3`,
      [...params, limit],
    ),
    query(`${FAILURES} AND NOT f.recovered ORDER BY f.created_at DESC, f.id DESC LIMIT 100`, params),
    query(`${FAILURES} ORDER BY f.created_at DESC, f.id DESC LIMIT ${RECENT_FAILURES}`, params),
  ]);
  return { runId: run.runId, feed: feed.rows, openFailures: open.rows.map(openShape), recentFailures: recent.rows };
}

// ---------- Runs ----------
// eventsDone = handled (done, or skipped because nothing had to act on it).
async function activeRun() {
  const { rows } = await query(
    `SELECT r.id, r.run_id AS "runId", r.source, r.status, r.ends_at AS "endsAt", r.seconds_per_minute AS "secondsPerMinute",
            e.received AS "eventsReceived", e.done AS "eventsDone", e.queued AS "eventsQueued", e.lag AS "queueLagSeconds"
     FROM runs r
     CROSS JOIN LATERAL (
       SELECT count(*)::int AS received,
              count(*) FILTER (WHERE status IN ('done','skipped'))::int AS done,
              count(*) FILTER (WHERE status IN ('new','processing'))::int AS queued,
              COALESCE(EXTRACT(EPOCH FROM now() - min(received_at) FILTER (WHERE status IN ('new','processing'))), 0)::float8 AS lag
       FROM events WHERE run_pk = r.id
     ) e
     WHERE r.status IN ('RUNNING','JOINING') AND r.run_id <> 'R-0'
     ORDER BY (r.status = 'RUNNING') DESC, r.created_at DESC LIMIT 1`,
  );
  if (!rows[0]) return null;
  const { id, queueLagSeconds, ...run } = rows[0];
  return { ...run, cityClock: cityNow(id), queueLagSeconds: Math.max(0, Math.round(queueLagSeconds * 10) / 10) };
}

export async function runs() {
  const [active, list] = await Promise.all([
    activeRun(),
    query(
      `WITH recent AS (SELECT * FROM runs ORDER BY created_at DESC LIMIT 50),
       e AS (
         SELECT run_pk, count(*)::int AS events,
                count(*) FILTER (WHERE status IN ('done','skipped'))::int AS done,
                count(*) FILTER (WHERE status = 'failed')::int AS failed
         FROM events WHERE run_pk IN (SELECT id FROM recent) GROUP BY run_pk),
       c AS (
         SELECT run_pk, count(*)::int AS cases, count(*) FILTER (WHERE status <> 'closed')::int AS open
         FROM cases WHERE run_pk IN (SELECT id FROM recent) GROUP BY run_pk),
       f AS (SELECT run_pk, count(*)::int AS failures FROM failures WHERE run_pk IN (SELECT id FROM recent) GROUP BY run_pk),
       l AS (SELECT run_pk, sum(usd)::float8 AS usd FROM llm_calls WHERE run_pk IN (SELECT id FROM recent) GROUP BY run_pk)
       SELECT r.run_id AS "runId", r.source, r.status, r.starts_at AS "startsAt", r.ends_at AS "endsAt",
              r.seconds_per_minute AS "secondsPerMinute", COALESCE(e.events, 0) AS events,
              COALESCE(e.done, 0) AS "eventsDone", COALESCE(e.failed, 0) AS "eventsFailed",
              COALESCE(c.cases, 0) AS cases, COALESCE(c.open, 0) AS "openCases",
              COALESCE(f.failures, 0) AS failures, COALESCE(l.usd, 0)::float8 AS "costUsd", r.created_at AS "createdAt"
       FROM recent r
       LEFT JOIN e ON e.run_pk = r.id LEFT JOIN c ON c.run_pk = r.id
       LEFT JOIN f ON f.run_pk = r.id LEFT JOIN l ON l.run_pk = r.id
       ORDER BY r.created_at DESC`,
    ),
  ]);
  return { active, runs: list.rows };
}

// ---------- Costs ----------
const SCOPE = '($1::boolean OR l.run_pk = $2::uuid)';

export async function costs(filter) {
  const run = await resolveRun(filter);
  const params = [run.all, run.pk];
  const sums = `count(*)::int AS calls, COALESCE(sum(l.tokens_in), 0)::int AS "tokensIn",
                COALESCE(sum(l.tokens_out), 0)::int AS "tokensOut", COALESCE(sum(l.usd), 0)::float8 AS usd`;
  const [totals, byStage, byModel, byCase, share] = await Promise.all([
    query(
      `SELECT COALESCE(sum(l.usd) FILTER (WHERE ${SCOPE}), 0)::float8 AS run,
              COALESCE(sum(l.usd), 0)::float8 AS "allRuns",
              count(*) FILTER (WHERE ${SCOPE})::int AS calls
       FROM llm_calls l`,
      params,
    ),
    query(`SELECT l.stage, ${sums} FROM llm_calls l WHERE ${SCOPE} GROUP BY l.stage ORDER BY usd DESC, l.stage`, params),
    query(
      `SELECT l.model, count(*)::int AS calls, COALESCE(sum(l.usd), 0)::float8 AS usd
       FROM llm_calls l WHERE ${SCOPE} GROUP BY l.model ORDER BY usd DESC, l.model`,
      params,
    ),
    query(
      `SELECT c.id AS "caseId", c.city_case_id AS "cityCaseId", c.title, r.run_id AS "runId", ${sums}
       FROM llm_calls l JOIN cases c ON c.id = l.case_id JOIN runs r ON r.id = c.run_pk
       WHERE ${SCOPE}
       GROUP BY c.id, r.run_id ORDER BY usd DESC, c.created_at DESC LIMIT 500`,
      params,
    ),
    // withoutLlmShare = 1 - (LLM calls of the run / case steps of the run), kept inside 0..1.
    // A simple estimate: one call is counted as one step. Calls outside a run (document library) don't count,
    // and with no case steps there is nothing to measure, which gives 0.
    query(
      `SELECT (SELECT count(*)::int FROM llm_calls l WHERE l.run_pk IS NOT NULL AND ${SCOPE}) AS calls,
              (SELECT count(*)::int FROM case_steps s JOIN cases c ON c.id = s.case_id
                WHERE $1::boolean OR c.run_pk = $2::uuid) AS steps`,
      params,
    ),
  ]);

  const total = totals.rows[0];
  const { calls, steps } = share.rows[0];
  return {
    runId: run.runId,
    totals: total,
    byStage: byStage.rows.map((row) => ({ ...row, share: total.run ? row.usd / total.run : 0 })),
    byModel: byModel.rows,
    byCase: byCase.rows,
    withoutLlmShare: steps ? Math.min(1, Math.max(0, 1 - calls / steps)) : 0,
  };
}

// ---------- City connection ----------
export function settings() {
  const key = config.CITY_KEY;
  return {
    cityUrl: config.CITY_URL,
    citySource: config.CITY_SOURCE,
    keyLast4: key.length >= 8 ? key.slice(-4) : null, // a short key would be mostly shown
    pipeline: config.PIPELINE,
    models: {
      light: config.GEMINI_MODEL_LIGHT,
      medium: config.GEMINI_MODEL_MEDIUM,
      heavy: config.GEMINI_MODEL_HEAVY,
    },
    ocrLocal: process.env.OCR_LOCAL === 'off' ? 'off' : 'on',
  };
}

export async function testCity() {
  const start = performance.now();
  const result = (ok, documents, error) => ({ ok, ms: Math.round(performance.now() - start), documents, error });
  if (!config.CITY_KEY) return result(false, null, 'CITY_KEY is not set.');
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No answer from the city in ${TEST_TIMEOUT_MS / 1000} s.`)), TEST_TIMEOUT_MS);
    });
    const page = await Promise.race([cityGet('/v1/documents?limit=1'), timeout]);
    if (!Number.isInteger(page?.total)) return result(false, null, 'The city sent an unexpected answer.');
    return result(true, page.total, null);
  } catch (err) {
    const status = err.group && err.code !== 'CITY_UNREACHABLE' ? `GET /v1/documents returned ${err.status}: ` : '';
    return result(false, null, `${status}${err.message}`.replaceAll(config.CITY_KEY, '***').slice(0, 300));
  } finally {
    clearTimeout(timer);
  }
}
