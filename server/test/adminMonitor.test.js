import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { activityQuery } from '../src/routes/adminMonitor.js';
import * as monitor from '../src/services/adminMonitor.js';
import { startFakeCity } from './support/fakeCity.js';

let city;
before(async () => {
  city = await startFakeCity();
});
after(async () => {
  await city.stop();
  await pool.end();
});

const latest = { mode: 'latest' };
const insert = async (sql, params) => (await query(`${sql} RETURNING id`, params)).rows[0].id;

test('empty database gives empty answers', async () => {
  assert.deepEqual(await monitor.activity(latest, 50), { runId: null, feed: [], openFailures: [], recentFailures: [] });
  assert.deepEqual(await monitor.runs(), { active: null, runs: [] });
  assert.deepEqual(await monitor.costs(latest), {
    runId: null,
    totals: { run: 0, allRuns: 0, calls: 0 },
    byStage: [],
    byModel: [],
    byCase: [],
    withoutLlmShare: 0,
  });
});

test('activity, runs and costs for the latest run', async () => {
  const addRun = (runId, status, age) =>
    insert(
      `INSERT INTO runs (city_fp, source, run_id, status, created_at)
       VALUES ('fp', 'test_runner', $1, $2, now() - make_interval(mins => $3))`,
      [runId, status, age],
    );
  const old = await addRun('R-1', 'ENDED', 10);
  const run = await addRun('R-2', 'RUNNING', 5);
  await addRun('R-0', 'JOINING', 0);

  const addEvent = (n, status) =>
    query(
      `INSERT INTO events (run_pk, n, kind, payload, status, received_at)
       VALUES ($1, $2, 'MESSAGE', '{}', $3, now() - interval '20 seconds')`,
      [run, n, status],
    );
  for (const [n, status] of ['done', 'skipped', 'failed', 'new'].entries()) await addEvent(n + 1, status);

  const addCase = (runPk, title) =>
    insert("INSERT INTO cases (run_pk, city_case_id, title, banks) VALUES ($1, 'K-1', $2, '{NEON}')", [runPk, title]);
  const oldCase = await addCase(old, 'Old');
  const caseId = await addCase(run, 'New');
  for (const [id, title] of [[oldCase, 'old step'], [caseId, 'a'], [caseId, 'b'], [caseId, 'c'], [caseId, 'd']]) {
    await query("INSERT INTO case_steps (case_id, actor, title) VALUES ($1, 'ai', $2)", [id, title]);
  }

  const addCall = (runPk, id, stage, usd) =>
    query(
      `INSERT INTO llm_calls (run_pk, case_id, stage, model, tokens_in, tokens_out, usd)
       VALUES ($1, $2, $3, 'm', 10, 5, $4)`,
      [runPk, id, stage, usd],
    );
  await addCall(run, caseId, 'judge', 0.03);
  await addCall(old, oldCase, 'read', 0.5);
  await addCall(null, null, 'prepare_docs', 1);

  await query("INSERT INTO failures (run_pk, kind, bank_id, detail) VALUES ($1, 'bank_timeout', 'SKY', 'x')", [run]);
  await query("INSERT INTO failures (run_pk, kind, recovered, recovered_at) VALUES ($1, 'llm_error', true, now())", [run]);
  await query("INSERT INTO failures (run_pk, kind) VALUES ($1, 'other_run')", [old]);
  await query("INSERT INTO failures (kind) VALUES ('doc_sync')");

  const activity = await monitor.activity(latest, 3);
  assert.equal(activity.runId, 'R-2');
  assert.deepEqual(activity.feed.map((s) => s.title), ['d', 'c', 'b']);
  assert.deepEqual(activity.feed[0].banks, ['NEON']);
  assert.deepEqual(activity.openFailures.map((f) => f.kind).sort(), ['bank_timeout', 'doc_sync']);
  assert.ok(!('recovered' in activity.openFailures[0]));
  assert.equal(activity.recentFailures.length, 3);
  assert.equal((await monitor.activity({ mode: 'all' }, 50)).feed.length, 5);

  const { active, runs } = await monitor.runs();
  assert.equal(active.runId, 'R-2');
  assert.deepEqual([active.eventsReceived, active.eventsDone, active.eventsQueued], [4, 2, 1]);
  assert.ok(active.queueLagSeconds >= 19);
  assert.equal(active.cityClock, null);
  const row = runs.find((r) => r.runId === 'R-2');
  assert.deepEqual(
    [row.events, row.eventsDone, row.eventsFailed, row.cases, row.openCases, row.failures, row.costUsd],
    [4, 2, 1, 1, 1, 2, 0.03],
  );

  const costs = await monitor.costs(latest);
  assert.deepEqual(costs.totals, { run: 0.03, allRuns: 1.53, calls: 1 });
  assert.deepEqual(costs.byStage, [{ stage: 'judge', calls: 1, tokensIn: 10, tokensOut: 5, usd: 0.03, share: 1 }]);
  assert.deepEqual(costs.byCase.map((c) => [c.title, c.cityCaseId, c.usd]), [['New', 'K-1', 0.03]]);
  assert.equal(costs.withoutLlmShare, 0.75);
  assert.equal((await monitor.costs({ mode: 'run', runId: 'R-1' })).totals.run, 0.5);
  assert.equal((await monitor.costs({ mode: 'all' })).totals.run, 1.53);
});

test('settings never carry the full key', () => {
  const settings = monitor.settings();
  assert.equal(settings.keyLast4, config.CITY_KEY.slice(-4));
  assert.ok(!JSON.stringify(settings).includes(config.CITY_KEY));
});

test('test-city: documents on success, a clear error otherwise', async () => {
  const ok = await monitor.testCity();
  assert.deepEqual([ok.ok, ok.documents, ok.error], [true, 0, null]);
  assert.equal(city.requests.at(-1).path, '/v1/documents?limit=1');

  city.failNext.push({ match: () => true, status: 401, error: 'BAD_KEY' });
  const refused = await monitor.testCity();
  assert.equal(refused.ok, false);
  assert.match(refused.error, /returned 401/);
});

test('activity limit is validated', () => {
  assert.equal(activityQuery.parse({}).limit, 50);
  assert.ok(!activityQuery.safeParse({ limit: '0' }).success);
  assert.ok(!activityQuery.safeParse({ limit: '999' }).success);
});
