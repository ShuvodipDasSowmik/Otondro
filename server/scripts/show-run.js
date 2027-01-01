// Prints our own records of a run: npm run show-run            (the latest run)
//                                  npm run show-run -- R-2     (the latest run with this id)
import { pool, query } from '../src/db.js';
import { cityFp } from '../src/services/events.js';

const runId = process.argv[2] ?? null;
const time = (cityAt) => cityAt?.slice(11, 16) ?? '--:--';

async function main() {
  const { rows: runs } = await query(
    `SELECT * FROM runs WHERE (city_fp = $1 OR city_fp LIKE $1 || ':old:%') AND run_id <> 'R-0' AND ($2::text IS NULL OR run_id = $2)
     ORDER BY created_at DESC LIMIT 1`,
    [cityFp, runId],
  );
  const run = runs[0];
  if (!run) return console.log('No run recorded yet. Press Start on the Test Runner first.');

  const [events, cases, failures, cost] = await Promise.all([
    query(`SELECT kind, status, count(*)::int AS n FROM events WHERE run_pk = $1 GROUP BY 1, 2 ORDER BY 1, 2`, [run.id]),
    query(`SELECT * FROM cases WHERE run_pk = $1 ORDER BY created_at`, [run.id]),
    query(`SELECT kind, detail, recovered FROM failures WHERE run_pk = $1 ORDER BY id`, [run.id]),
    query(`SELECT COALESCE(sum(usd), 0) AS usd FROM llm_calls WHERE run_pk = $1`, [run.id]),
  ]);
  const { rows: gaps } = await query(
    `SELECT n FROM generate_series((SELECT min(n) FROM events WHERE run_pk = $1), $2::int) AS n
     WHERE NOT EXISTS (SELECT 1 FROM events WHERE run_pk = $1 AND events.n = n.n)`,
    [run.id, run.last_n],
  );

  console.log(`${run.run_id}: ${run.status}, last event ${run.last_n}, LLM cost $${Number(cost.rows[0].usd)}`);
  console.log(`missing events: ${gaps.length ? gaps.map((g) => g.n).join(', ') : 'none'}`);
  for (const e of events.rows) console.log(`  ${e.kind.padEnd(14)} ${e.status.padEnd(10)} ${e.n}`);
  for (const f of failures.rows) console.log(`  failure: ${f.detail} (${f.recovered ? 'recovered' : 'OPEN'})`);
  for (const c of cases.rows) {
    console.log(`\n${c.city_case_id} ${c.title ?? ''} [${c.status}${c.outcome ? `, ${c.outcome}` : ''}] banks: ${c.banks.join(', ')}, cost $${Number(c.cost_usd)}`);
    const { rows: steps } = await query('SELECT * FROM case_steps WHERE case_id = $1 ORDER BY id', [c.id]);
    for (const s of steps) {
      console.log(`  ${time(s.city_at)} ${s.actor.padEnd(7)} ${s.title}${s.result ? ` -> ${s.result}` : ''}`);
      if (s.detail) console.log(`                ${s.detail}`);
    }
  }
}

try {
  await main();
} finally {
  await pool.end();
}
