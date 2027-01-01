// Builds the five library rule sheets (one model call each) and prints them with their cost.
import { pool, query } from '../src/db.js';
import { costUsd } from '../src/services/llmCosts.js';
import { buildRuleSheet } from '../src/services/pipeline/ruleSheet.js';

const BANKS = ['BCB', 'DOEL', 'NEON', 'OHB', 'SKY'];
const HIDDEN = new Set(['documentId', 'evidence', 'quote']);

const line = (entry) => {
  const extra = Object.entries(entry)
    .filter(([key, value]) => !HIDDEN.has(key) && value !== null && value !== false)
    .map(([key, value]) => `${key}=${typeof value === 'object' ? `${value.value} ${value.from}-${value.to}` : value}`);
  return [entry.documentId, `[${entry.evidence.join('+')}]`, ...extra, `"${entry.quote.slice(0, 90)}"`].join(' ');
};

try {
  const since = (await query('SELECT now() AS t')).rows[0].t;
  const started = Date.now();
  const sheets = await Promise.allSettled(BANKS.map((bankId) => buildRuleSheet(bankId)));

  for (const [i, result] of sheets.entries()) {
    if (result.status === 'rejected') {
      console.log(`\n== ${BANKS[i]} FAILED: ${result.reason.message}`);
      process.exitCode = 1;
      continue;
    }
    const sheet = result.value;
    console.log(`\n== ${sheet.bankId} (from ${sheet.sourceDocuments.join(', ')})`);
    for (const list of ['freeze', 'confirm', 'release']) {
      for (const entry of sheet[list]) console.log(`  ${list.padEnd(7)} ${line(entry)}`);
    }
    for (const note of sheet.notes) console.log(`  note    ${note}`);
  }

  const { rows } = await query(
    "SELECT model, tokens_in, tokens_out, latency_ms FROM llm_calls WHERE stage = 'rule_sheet' AND created_at >= $1",
    [since],
  );
  const usd = rows.reduce((sum, r) => sum + costUsd(r.model, r.tokens_in, r.tokens_out), 0);
  const tokensIn = rows.reduce((sum, r) => sum + r.tokens_in, 0);
  const tokensOut = rows.reduce((sum, r) => sum + r.tokens_out, 0);
  console.log(
    `\n${rows.length} calls, ${tokensIn} tokens in, ${tokensOut} out, $${usd.toFixed(4)}, ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
} catch (err) {
  console.error('rule-sheets failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
