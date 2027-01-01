// Reads the city's document library and builds the rule cards. Safe to re-run; --force prepares everything again.
import { pool, query } from '../src/db.js';
import { libraryCost, syncLibrary } from '../src/services/bankRules.js';

const count = async (sql) =>
  (await query(sql)).rows.map((r) => `${r.key}=${r.n}`).join(' ') || '-';

try {
  const report = await syncLibrary({
    force: process.argv.includes('--force'),
    onProgress: ({ done, total, id, outcome, error }) =>
      console.log(`[${done}/${total}] ${id} ${outcome}${error ? `: ${error}` : ''}`),
  });
  const library = 'FROM documents WHERE run_pk IS NULL';
  console.log(`\ndocuments: ${report.total} (prepared ${report.prepared}, skipped ${report.skipped}, failed ${report.failed.length})`);
  console.log(`by status: ${await count(`SELECT status AS key, count(*) AS n ${library} GROUP BY 1 ORDER BY 1`)}`);
  console.log(`PDFs by via: ${await count(`SELECT COALESCE(extracted_via, 'unread') AS key, count(*) AS n ${library} AND attachment IS NOT NULL GROUP BY 1 ORDER BY 1`)}`);
  console.log(`fraud-related: ${(await query(`SELECT count(*) AS n ${library} AND fraud_related`)).rows[0].n}`);
  console.log(`rule cards: ${(await query('SELECT count(*) AS n FROM rule_cards WHERE run_pk IS NULL AND active')).rows[0].n}`);
  console.log(`LLM cost (all library preparation so far): $${(await libraryCost()).toFixed(4)}`);
  if (report.failed.length) process.exitCode = 1;
} catch (err) {
  console.error('prepare:docs failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
