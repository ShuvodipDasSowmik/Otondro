// Plays practice problems on the local Test Runner and prints what our backend did. It only observes:
// the backend must already be running. See docs/TESTING.md.
//   npm run scoreboard                                   test-1 ... test-6
//   npm run scoreboard -- D1 D4 test-8 --speed 9         any list, or `all`
//   options: --speed <seconds per city minute, default 2>  --timeout-min <default 20>  --json <file>
import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { getAction, getFreeze, getRun } from '../src/services/cityClient.js';
import { cityFingerprint } from '../src/services/cityFp.js';

const DEFAULT_PROBLEMS = ['test-1', 'test-2', 'test-3', 'test-4', 'test-5', 'test-6'];
const POLL_MS = 3000;
const JOIN_LIMIT_MS = 60_000; // banks connect within seconds when our backend is up
const USAGE = 'Usage: npm run scoreboard -- [problems... | all] [--speed 2] [--timeout-min 20] [--json out.json]';

const cityFp = cityFingerprint(config.CITY_URL, config.CITY_KEY);
const FREEZE_ACTIONS = ['REQUEST_FREEZE', 'CONFIRM_FREEZE', 'RELEASE_FREEZE', 'ESCALATE'];
const money = (usd) => `$${Number(usd).toFixed(4)}`;
const taka = (n) => `${Number(n).toLocaleString('en-US')} Tk`;
const tally = (list) => {
  const counts = {};
  for (const item of list) counts[item] = (counts[item] ?? 0) + 1;
  return Object.entries(counts).map(([name, n]) => (n > 1 ? `${name} x${n}` : name)).join(', ') || '-';
};

// ---------- The Test Runner's dashboard API (what its web page uses) ----------
async function dashboard(path, body) {
  let res;
  try {
    res = await fetch(`${config.CITY_URL}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body && { 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Error(`The Test Runner at ${config.CITY_URL} does not answer (${err.name}). Is its container running?`);
  }
  const answer = await res.json().catch(() => null);
  if (!res.ok || !answer) {
    const why = answer?.message ?? answer?.error ?? `HTTP ${res.status}`;
    throw new Error(`Test Runner ${path.split('?')[0]}: ${why}. The dashboard exists only on the local Test Runner.`);
  }
  return answer;
}
// `after` and `log` are the first event and log line wanted. A run is left out of the answer if `log` is past the end.
const dashboardState = (run = '') => dashboard(`/dashboard?run=${encodeURIComponent(run)}&after=0&log=0`);

// ---------- One run ----------
let activeRun = null;
const stopRun = (runId) => dashboard('/dashboard/stop', { run_id: runId }).catch((err) => console.error(err.message));

async function playRun(problem, teamUrl, speed, timeoutMs) {
  const going = (await dashboardState()).runs.filter((r) => r.status !== 'ENDED');
  if (going.length >= 2) throw new Error('Two runs are already going. Stop one on the dashboard first.');
  const { rows } = await query('SELECT now() AS now'); // our run row must be newer than this
  const startedAt = Date.now();
  const { run_id: runId } = await dashboard('/dashboard/start', { problem, team_url: teamUrl, seconds_per_minute: speed });
  activeRun = runId;
  console.log(`\n${problem}: started ${runId} at ${speed} s per city minute`);

  let last = '';
  let note = null;
  for (;;) {
    await sleep(POLL_MS);
    let run = null;
    try {
      run = await getRun(runId);
    } catch (err) {
      console.error(`  poll failed: ${err.message}`);
    }
    if (run) {
      const line = `${run.status}, ${run.messages.length} messages, ${run.cases.length} cases`;
      if (line !== last) console.log(`  ${String(run.at).slice(11, 16)} ${line}`);
      last = line;
      if (run.status === 'ENDED') break;
    }
    const waited = Date.now() - startedAt;
    const stuck = run?.status === 'JOINING' && waited > JOIN_LIMIT_MS;
    if (stuck || waited > timeoutMs) {
      note = stuck ? 'never started: the banks did not connect' : 'timed out, stopped';
      console.log(`  ${note}`);
      await stopRun(runId);
      break;
    }
  }
  activeRun = null;
  return { runId, note, dbSince: rows[0].now, seconds: Math.round((Date.now() - startedAt) / 1000) };
}

// ---------- What the city saw ----------
async function cityResults(runId) {
  const run = await getRun(runId);
  const view = (await dashboardState(runId)).run; // messages, replies and the Test Runner's own summary
  const messages = new Map((view?.events ?? []).filter((e) => e.kind === 'MESSAGE').map((e) => [e.id, e]));
  const cases = [];
  for (const c of run.cases) {
    const actions = await Promise.all(c.action_ids.map((id) => getAction(runId, id)));
    const freezes = await Promise.all(c.freeze_ids.map((id) => getFreeze(runId, id)));
    const firstMessage = Math.min(...c.message_ids.map((id) => Date.parse(messages.get(id)?.at)).filter(Number.isFinite));
    const firstRequest = Math.min(...actions.filter((a) => a.type === 'REQUEST_FREEZE').map((a) => Date.parse(a.started_at)));
    const minutes = (firstRequest - firstMessage) / 60_000;
    cases.push({
      caseId: c.case_id,
      closed: Boolean(c.closed_at),
      outcome: c.outcome,
      messageIds: c.message_ids,
      actions: actions.map((a) => ({
        id: a.action_id,
        type: a.type,
        // null result = the city had not answered when the run ended
        result: a.result ? (a.result.status ?? a.result.error ?? 'DONE') : 'PENDING',
        reason: a.result?.reason ?? a.result?.error ?? null,
      })),
      freezes: freezes.map((f) => ({ id: f.freeze_id, account: f.account_id, amount: f.amount, status: f.status, kind: f.kind })),
      minutesToFirstFreeze: Number.isFinite(minutes) ? Math.round(minutes) : null,
    });
  }
  const inCase = new Set(run.cases.flatMap((c) => c.message_ids));
  const replied = new Set((view?.replies ?? []).map((r) => r.message_id));
  const loose = run.messages.filter((id) => !inCase.has(id));
  return {
    status: run.status,
    messages: run.messages.length,
    repliedOnly: loose.filter((id) => replied.has(id)).length,
    notPickedUp: loose.filter((id) => !replied.has(id)).length,
    eventsWaiting: view?.waiting?.length ?? 0,
    summary: view?.summary ?? null,
    cases,
  };
}

// ---------- What we recorded ----------
async function ourResults(runId, since) {
  const find = () =>
    query('SELECT id, status FROM runs WHERE city_fp = $1 AND run_id = $2 AND created_at >= $3', [cityFp, runId, since]);
  let run = (await find()).rows[0];
  // Give the backend a moment to finish the events it still has.
  for (let i = 0; i < 10; i++) {
    const busy = run && (await query(`SELECT 1 FROM events WHERE run_pk = $1 AND status IN ('new','processing') LIMIT 1`, [run.id])).rowCount;
    if (run && !busy) break;
    await sleep(1000);
    run = (await find()).rows[0];
  }
  if (!run) return null;
  const p = [run.id];
  const [events, cases, steps, failures, llm] = await Promise.all([
    query('SELECT status, count(*)::int AS n FROM events WHERE run_pk = $1 GROUP BY 1', p),
    query('SELECT id, city_case_id, kind, status, outcome FROM cases WHERE run_pk = $1 ORDER BY created_at', p),
    query(
      `SELECT s.case_id, s.title, COALESCE(s.data->>'blocked' = 'true', false) AS blocked
       FROM case_steps s JOIN cases c ON c.id = s.case_id WHERE c.run_pk = $1 ORDER BY s.id`,
      p,
    ),
    query('SELECT case_id, kind, detail, recovered FROM failures WHERE run_pk = $1 ORDER BY id', p),
    query(
      `SELECT case_id, count(*)::int AS calls, count(*) FILTER (WHERE NOT ok)::int AS failed, COALESCE(sum(usd), 0)::float AS usd
       FROM llm_calls WHERE run_pk = $1 GROUP BY 1`,
      p,
    ),
  ]);
  const total = (key) => llm.rows.reduce((sum, r) => sum + r[key], 0);
  return {
    events: Object.fromEntries(events.rows.map((r) => [r.status, r.n])),
    cases: cases.rows.map((c) => {
      const mine = steps.rows.filter((s) => s.case_id === c.id);
      return {
        caseId: c.city_case_id,
        kind: c.kind,
        status: c.status,
        outcome: c.outcome,
        steps: mine.length,
        blocked: mine.filter((s) => s.blocked).map((s) => s.title),
        llmUsd: llm.rows.find((r) => r.case_id === c.id)?.usd ?? 0,
      };
    }),
    failures: failures.rows.map(({ kind, detail, recovered }) => ({ kind, detail, recovered })),
    llmCalls: total('calls'),
    llmFailed: total('failed'),
    llmUsd: total('usd'),
  };
}

// ---------- Printing ----------
function totalsOf({ city, ours }) {
  const actions = city.cases.flatMap((c) => c.actions).filter((a) => FREEZE_ACTIONS.includes(a.type));
  return {
    cases: city.cases.length,
    closed: city.cases.filter((c) => c.closed).length,
    accepted: actions.filter((a) => ['ACCEPTED', 'APPROVED'].includes(a.result)).length,
    refused: actions.filter((a) => !['ACCEPTED', 'APPROVED', 'PENDING'].includes(a.result)),
    blocked: ours?.cases.reduce((n, c) => n + c.blocked.length, 0) ?? 0,
    failures: ours?.failures.length ?? 0,
    llmCalls: ours?.llmCalls ?? 0,
    llmUsd: ours?.llmUsd ?? 0,
  };
}

function caseLine(c, mine) {
  const freezes = c.freezes.map((f) => `${taka(f.amount)} ${f.account} ${f.status}${f.kind === 'TEMPORARY' ? ' (temporary)' : ''}`);
  const refused = c.actions.filter((a) => FREEZE_ACTIONS.includes(a.type) && a.reason);
  return [
    c.closed ? (c.outcome ?? 'closed') : 'LEFT OPEN',
    `froze ${freezes.join('; ') || 'nothing'}`,
    refused.length && `refused: ${tally(refused.map((a) => `${a.type} ${a.reason}`))}`,
    c.minutesToFirstFreeze != null && `first freeze request after ${c.minutesToFirstFreeze} city min`,
    `actions: ${tally(c.actions.map((a) => a.type))}`,
    mine ? `ours: ${mine.kind ?? '?'}, ${mine.steps} steps, ${mine.blocked.length} blocked, ${money(mine.llmUsd)}` : 'ours: no record',
  ].filter(Boolean).join(' | ');
}

function report({ problem, runId, note, seconds, city, ours }) {
  const t = totalsOf({ city, ours });
  console.log(`\n== ${problem} (${runId}, ${city.status}${note ? `, ${note}` : ''}, ${seconds} s real) ==`);
  console.log(`messages ${city.messages} (replied without a case ${city.repliedOnly}, not picked up ${city.notPickedUp}), events not delivered ${city.eventsWaiting}`);
  console.log(`cases ${t.cases} (closed ${t.closed}, open ${t.cases - t.closed}), outcomes: ${tally(city.cases.map((c) => c.outcome).filter(Boolean))}`);
  console.log(`freeze actions: ${t.accepted} accepted, ${t.refused.length} refused${t.refused.length ? ` (${tally(t.refused.map((a) => a.reason ?? a.result))})` : ''}`);
  if (ours) {
    const open = ours.failures.filter((f) => !f.recovered).length;
    console.log(`ours: ${ours.cases.length} cases, ${ours.cases.reduce((n, c) => n + c.steps, 0)} steps, ${t.blocked} blocked, ${t.failures} failures (${open} open), events ${Object.entries(ours.events).map(([s, n]) => `${s} ${n}`).join(' ') || 'none'}`);
    console.log(`LLM: ${ours.llmCalls} calls (${ours.llmFailed} failed), ${money(ours.llmUsd)}`);
    for (const f of ours.failures.slice(0, 5)) console.log(`  failure: ${f.kind} ${f.detail ?? ''}`.slice(0, 160));
  } else {
    console.log('ours: NO RUN RECORD. The backend did not get the events, or it uses another CITY_URL/CITY_KEY or database.');
  }
  if (city.summary) {
    const { title, percent, notes = [] } = city.summary;
    console.log(`Test Runner says: ${title}${percent == null ? '' : ` (${percent}%)`}`);
    for (const n of notes) console.log(`  ${n.ok ? 'ok ' : 'BAD'} ${n.text}`);
  }
  for (const c of city.cases) {
    const mine = ours?.cases.find((o) => o.caseId === c.caseId);
    console.log(`  ${c.caseId}: ${caseLine(c, mine)}`);
    for (const title of mine?.blocked ?? []) console.log(`      blocked: ${title}`);
  }
}

function reportTotals(results) {
  console.log('\nproblem   score  cases  closed  accepted  refused  blocked  failures  LLM calls  cost');
  const sum = { cases: 0, closed: 0, accepted: 0, refused: 0, blocked: 0, failures: 0, llmCalls: 0, llmUsd: 0 };
  const row = (name, score, t) =>
    console.log(
      name.padEnd(10) + String(score).padEnd(7) + String(t.cases).padEnd(7) + String(t.closed).padEnd(8) +
        String(t.accepted).padEnd(10) + String(t.refused).padEnd(9) + String(t.blocked).padEnd(9) +
        String(t.failures).padEnd(10) + String(t.llmCalls).padEnd(11) + money(t.llmUsd),
    );
  for (const r of results) {
    if (r.error) {
      console.log(`${r.problem.padEnd(10)}failed: ${r.error}`);
      continue;
    }
    const t = totalsOf(r);
    const line = { ...t, refused: t.refused.length };
    for (const key of Object.keys(sum)) sum[key] += line[key];
    row(r.problem, r.city.summary?.percent == null ? '-' : `${r.city.summary.percent}%`, line);
  }
  row('TOTAL', '', sum);
}

// ---------- Main ----------
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { speed: { type: 'string', default: '2' }, 'timeout-min': { type: 'string', default: '20' }, json: { type: 'string' } },
  });
  const speed = Number(values.speed);
  const timeoutMs = Number(values['timeout-min']) * 60_000;
  if (!Number.isInteger(speed) || speed < 1 || speed > 600 || !(timeoutMs > 0)) throw new Error(USAGE);
  if (!config.CITY_KEY) throw new Error('CITY_KEY is empty in .env. Copy it from the Test Runner dashboard.');

  const state = await dashboardState();
  const all = [...state.problems, ...state.cases];
  const problems = positionals.includes('all') ? all : positionals.length ? positionals : DEFAULT_PROBLEMS;
  const unknown = problems.filter((p) => !all.includes(p));
  if (unknown.length) {
    throw new Error(`Unknown problem: ${unknown.join(', ')}. Known: ${all.join(' ')}\n${USAGE}\n(npm needs the "--" before any option.)`);
  }

  if (!state.team) throw new Error(`No team is registered. Open ${config.CITY_URL} and register one.`);
  const check = await dashboard('/dashboard/check', { team_url: state.team.url });
  if (!check.ok) {
    throw new Error(`The Test Runner can't reach ${state.team.url}: ${check.reason}\nStart the server: cd server && npm run dev (with this CITY_KEY in .env).`);
  }

  const results = [];
  for (const problem of problems) {
    try {
      const played = await playRun(problem, state.team.url, speed, timeoutMs);
      const city = await cityResults(played.runId);
      const ours = await ourResults(played.runId, played.dbSince).catch((err) => {
        console.error(`  our database could not be read: ${err.message}`);
        return null;
      });
      const result = { problem, runId: played.runId, note: played.note, seconds: played.seconds, speed, city, ours };
      results.push(result);
      report(result);
    } catch (err) {
      console.error(`${problem}: ${err.message}`);
      results.push({ problem, error: err.message });
      if (activeRun) await stopRun(activeRun);
      activeRun = null;
      process.exitCode = 1;
    }
    // Saved after every run, so stopping halfway keeps what was done.
    if (values.json) await writeFile(values.json, JSON.stringify(results, null, 2));
  }
  reportTotals(results);
  if (values.json) console.log(`\nDetails written to ${values.json}`);
}

process.once('SIGINT', async () => {
  if (activeRun) await stopRun(activeRun);
  process.exit(130);
});

try {
  await main();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
