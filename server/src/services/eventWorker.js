// Takes saved events and handles them: in order inside a case, side by side across cases (F2).
// The database is the queue, so a restart loses nothing.
import { query } from '../db.js';
import { recordFailure, resolveFailures } from './caseRecords.js';
import { refreshStartingFreezes, settleUnclearActions } from './cityActions.js';
import { getInbox } from './cityClient.js';
import { cityNow, syncClock } from './cityClock.js';
import { cityFp, storeEvent } from './events.js';
import { maskText } from './phoneMask.js';
import { builtIn } from './runEvents.js';

const MAX_AT_ONCE = 6;
const MAX_ATTEMPTS = 3;
const MAX_ATTEMPTS_OUTAGE = 60; // about 15 minutes: a bank, the AI or the database that is down comes back, and a lost message does not
const RETRY_WAIT_MS = 1000;
const LONGEST_WAIT_MS = 15_000;
const SWEEP_MS = 10_000;
const STOP_WAIT_MS = 8000;

const NO_AI_NEEDED = new Set(['BANK_JOINED', 'RUN_STARTED', 'RUN_ENDED']);

const handlers = new Map(); // kind -> AI handler
const running = new Map(); // event id -> promise
const retryAt = new Map(); // event id -> time
const unsaved = new Set(); // events still 'processing' in the database, because saving their failure failed too
const sweepTasks = new Map(); // fn -> ids of the runs it is still busy with
let pumping = null;
let pumpAgain = false;
let sweepTimer = null;
let stopped = true;

export function onEvent(kind, handler) {
  if (handlers.has(kind)) throw new Error(`${kind} already has a handler`);
  handlers.set(kind, handler);
}

// fn(run) is called for each active run on every sweep. Not awaited, and not again for a run while still busy with it.
export function onSweep(fn) {
  if (!sweepTasks.has(fn)) sweepTasks.set(fn, new Set());
}

function runSweepTasks(runs) {
  for (const [fn, busy] of sweepTasks) {
    for (const run of runs.filter((r) => !busy.has(r.id))) {
      busy.add(run.id);
      Promise.resolve()
        .then(() => fn(run))
        .catch((err) => console.error(`sweep task for ${run.run_id}: ${maskText(err.message)}`))
        .finally(() => busy.delete(run.id));
    }
  }
}

// The lane is read from the current data: a message moves into its case's lane as soon as it is linked,
// even while it is still being handled. Sorting by n keeps a run in order and lets two runs take turns.
const QUEUE = `
  SELECT e.id, e.status, COALESCE(
    m.case_id::text, a.case_id::text, f.case_id::text,
    CASE WHEN e.kind = 'MESSAGE' THEN 'message:' || (e.payload->>'id')
         WHEN e.kind = 'CALLER_UPDATE' THEN 'message:' || (e.payload->>'message_id')
         WHEN e.kind IN ('ACTION_RESULT','TRANSFER_SEEN') THEN 'action:' || (e.payload->>'action_id')
         WHEN e.kind = 'BANK_JOINED' THEN 'bank:' || (e.payload->>'bank')
         ELSE 'run' END || ':' || e.run_pk) AS lane
  FROM events e
  JOIN runs r ON r.id = e.run_pk
  LEFT JOIN case_messages m ON m.run_pk = e.run_pk
    AND m.city_message_id = CASE e.kind WHEN 'MESSAGE' THEN e.payload->>'id' WHEN 'CALLER_UPDATE' THEN e.payload->>'message_id' END
  LEFT JOIN actions a ON a.run_pk = e.run_pk AND a.city_action_id = e.payload->>'action_id'
  LEFT JOIN freezes f ON f.run_pk = e.run_pk AND e.kind = 'FREEZE_LAPSED' AND f.city_freeze_id = e.payload->>'freeze_id'
  WHERE r.city_fp = $1 AND e.status IN ('new','processing')
  ORDER BY e.n, e.id`;

async function startReadyEvents() {
  if (unsaved.size) {
    const ids = [...unsaved];
    await query(`UPDATE events SET status = 'new' WHERE id = ANY($1::bigint[]) AND status = 'processing'`, [ids]);
    ids.forEach((id) => unsaved.delete(id));
  }
  const { rows } = await query(QUEUE, [cityFp]);
  const busyLanes = new Set(rows.filter((e) => e.status === 'processing' || running.has(e.id)).map((e) => e.lane));
  for (const { id, status, lane } of rows) {
    if (running.size >= MAX_AT_ONCE) return;
    if (status !== 'new' || busyLanes.has(lane)) continue;
    busyLanes.add(lane); // later events of this lane wait, also when this one is waiting for its retry
    if ((retryAt.get(id) ?? 0) > Date.now()) continue;
    running.set(id, handle(id).finally(() => {
      running.delete(id);
      wake();
    }));
  }
}

// Safe to call at any time. Calls during a look at the queue lead to one more look.
export function wake() {
  if (stopped) return;
  sweepTimer ??= setTimeout(sweep, SWEEP_MS);
  if (pumping) {
    pumpAgain = true;
    return;
  }
  pumping = startReadyEvents()
    .catch((err) => console.error('event queue:', err.message)) // the next sweep looks again
    .finally(() => {
      pumping = null;
      if (pumpAgain) {
        pumpAgain = false;
        wake();
      }
    });
}

async function handle(id) {
  let event;
  let ctx;
  try {
    const { rows } = await query(
      `UPDATE events e SET status = 'processing', attempts = attempts + 1 FROM runs r
       WHERE e.id = $1 AND e.status = 'new' AND r.id = e.run_pk
       RETURNING e.payload, e.attempts, r.id AS run_pk, r.run_id, r.status AS run_status`,
      [id],
    );
    if (!rows[0]) return;
    event = rows[0].payload;
    ctx = { runPk: rows[0].run_pk, runId: rows[0].run_id, eventId: id, attempt: rows[0].attempts, caseId: null };

    const contexts = (await builtIn[event.kind]?.(event, ctx)) ?? [ctx];
    // After the end of a run only the records are brought up to date. No AI money is spent.
    const handler = rows[0].run_status === 'ENDED' ? null : handlers.get(event.kind);
    if (handler) for (const context of contexts) await handler(event, context);
    await finishEvent(id, handler || NO_AI_NEEDED.has(event.kind) ? 'done' : 'skipped');
  } catch (err) {
    await handleFailure(id, event, ctx, err).catch((dbErr) => {
      console.error('could not save a failure:', dbErr.message);
      unsaved.add(id); // or it would block its case until the next restart
    });
  }
}

async function finishEvent(id, status, error = null) {
  await query('UPDATE events SET status = $2, error = $3, processed_at = now() WHERE id = $1', [id, status, error]);
  retryAt.delete(id);
}

// No connection to the database, or it is shutting down or starting. pg gives some of these no code.
const isDbAway = ({ code = '', message = '' }) =>
  /^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|08|57P0[1-3]|53300)/.test(code)
  || /Connection terminated|timeout exceeded when trying to connect|connection error and is not queryable/.test(message);
const isOutage = (err) =>
  ['busy', 'unclear'].includes(err.group) || ['ML_UNAVAILABLE', 'LLM_FAILED'].includes(err.code) || isDbAway(err);

async function handleFailure(id, event, ctx, err) {
  const detail = maskText(`${event?.kind ?? 'event'}: ${err.code ?? err.name}: ${err.message}`);
  console.error(`event ${ctx?.runId ?? ''}#${event?.n ?? id} (try ${ctx?.attempt ?? 0}) ${detail}`);
  if (!ctx || ctx.attempt < (isOutage(err) ? MAX_ATTEMPTS_OUTAGE : MAX_ATTEMPTS)) {
    const wait = Math.min(LONGEST_WAIT_MS, RETRY_WAIT_MS * 2 ** ((ctx?.attempt ?? 1) - 1));
    retryAt.set(id, Date.now() + wait);
    setTimeout(wake, wait + 10).unref();
    await query(`UPDATE events SET status = 'new', error = $2 WHERE id = $1 AND status = 'processing'`, [id, detail]);
    return;
  }
  await finishEvent(id, 'failed', detail);
  await recordFailure({ runPk: ctx.runPk, kind: 'event_failed', bankId: event.bank, detail });
}

// ---------- Catching up (R22) ----------
// Asks the city for every event after the first gap in our numbers.
async function catchUp(run) {
  const { rows } = await query(
    `SELECT COALESCE(min(e.n), 0) AS after FROM events e
     WHERE e.run_pk = $1 AND NOT EXISTS (SELECT 1 FROM events next WHERE next.run_pk = $1 AND next.n = e.n + 1)
       AND (SELECT min(n) FROM events WHERE run_pk = $1) <= 1`,
    [run.id],
  );
  let missed = 0;
  for (const event of await getInbox(run.run_id, rows[0].after)) {
    if (await storeEvent(event)) missed += 1;
  }
  return missed;
}

async function lookAfter(run, { restarted }) {
  try {
    const missed = await catchUp(run);
    if (restarted && missed > 0) {
      console.log(`caught up with ${missed} missed events of ${run.run_id}`);
      await recordFailure({ runPk: run.id, kind: 'restart_catchup', detail: `Stopped for a while, ${missed} events fetched again` });
      await resolveFailures({ runPk: run.id, kind: 'restart_catchup' });
    }
    if (run.seconds_per_minute && !cityNow(run.id)) await syncClock(run);
    await settleUnclearActions(run.id);
    await refreshStartingFreezes(run.id, run.run_id);
  } catch (err) {
    if (err.code === 'RUN_NOT_FOUND') {
      // The city started again and forgot this run.
      await query(`UPDATE runs SET status = 'ENDED', ended_at = now() WHERE id = $1`, [run.id]);
      return;
    }
    console.error(`looking after ${run.run_id}: ${maskText(err.message)}`);
  }
}

const activeRuns = async () =>
  (await query(
    `SELECT id, run_id, seconds_per_minute FROM runs WHERE city_fp = $1 AND status <> 'ENDED' AND run_id <> 'R-0'`,
    [cityFp],
  )).rows;

async function sweep({ restarted = false } = {}) {
  let active = [];
  try {
    active = await activeRuns();
    await Promise.all(active.map((run) => lookAfter(run, { restarted })));
    if (!stopped) runSweepTasks(active);
  } catch (err) {
    console.error('sweep:', err.message);
    active = [null]; // the database didn't answer: look again later
  }
  sweepTimer = null;
  if (stopped) return;
  // With no run going on, nothing is asked until the next event arrives.
  if (active.length) sweepTimer = setTimeout(sweep, SWEEP_MS);
  if (active.length) wake();
}

export async function startWorker() {
  // Only one backend runs at a time, so whatever is 'processing' now was cut off by a stop.
  await query(
    `UPDATE events e SET status = 'new' FROM runs r WHERE r.id = e.run_pk AND r.city_fp = $1 AND e.status = 'processing'`,
    [cityFp],
  );
  // City time first, so that every step gets its time.
  const started = (await activeRuns()).filter((run) => run.seconds_per_minute);
  await Promise.allSettled(started.map(syncClock));
  stopped = false;
  sweepTimer = setTimeout(() => {}, 0); // keeps wake() from starting a second sweep during this one
  await sweep({ restarted: true });
  wake();
}

// Takes no new events and gives the current ones a moment to finish.
export async function stopWorker() {
  stopped = true;
  clearTimeout(sweepTimer);
  sweepTimer = null;
  await Promise.race([Promise.allSettled(running.values()), new Promise((r) => setTimeout(r, STOP_WAIT_MS).unref())]);
}
