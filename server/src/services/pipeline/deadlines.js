// Nothing waits forever. Called every few seconds for each run: moves cases on when a deadline passes,
// and repeats what a failure or a restart left undone.
import { query } from '../../db.js';
import { cityNow } from '../cityClock.js';
import { isReading, startReadingFiles, unreadFiles } from './callerAnswers.js';
import { loadCase, toCaseFile } from './caseFile.js';
import { advanceCase, needsRetry } from './orchestrator.js';
import { forgetRecords, traceCase, watchHolders } from './traceMoney.js';

const told = new Map(); // case -> what we already acted on

async function checkCase(caseId) {
  const row = await loadCase(caseId);
  if (!row.investigation) return; // its message is still being handled
  // The run is about to end: close now on what we know. Tracing again or reading files first made the close late (R-7).
  if (toCaseFile(row).deadlines.some((d) => d.kind === 'RUN_ENDS' && d.passed)) return advanceCase(caseId, { trigger: 'RUN_ENDS' });
  if (!isReading(caseId) && unreadFiles(row).length) startReadingFiles(caseId);

  const { trace } = row.investigation;
  if (trace) await watchHolders(caseId, trace, cityNow(row.run_pk));
  else await traceCase(caseId);

  const known = told.get(caseId) ?? told.set(caseId, new Set()).get(caseId);
  const { deadlines, freezes, linkedCases } = toCaseFile(row);
  const news = [
    ...deadlines.filter((d) => d.passed).map((d) => `${d.kind} ${d.at}`),
    ...freezes.filter((f) => f.status === 'ACTIVE').map((f) => `${f.freezeId} ACTIVE`), // no event says that it started
    ...linkedCases.filter((l) => l.kind === 'THEFT').map((l) => `LINKED ${l.caseId} ${l.accountId}`),
  ].filter((item) => !known.has(item));
  if (trace && !news.length && !needsRetry(caseId)) return;
  await advanceCase(caseId);
  news.forEach((item) => known.add(item)); // after it worked, so that a failure is tried again
}

export async function checkDeadlines({ id: runPk }) {
  if (!cityNow(runPk)) return;
  const { rows } = await query(
    `SELECT id, status, EXISTS (SELECT 1 FROM freezes f WHERE f.case_id = c.id AND f.status = 'UNDER_REVIEW') AS review
     FROM cases c WHERE run_pk = $1`,
    [runPk],
  );
  for (const { id } of rows.filter((c) => c.status !== 'open')) {
    forgetRecords(id);
    told.delete(id);
  }
  const results = await Promise.allSettled([
    ...rows.filter((c) => c.status === 'open').map((c) => checkCase(c.id)),
    // A freeze under review doesn't count, so a closed case that has one is not finished.
    ...rows.filter((c) => c.status === 'closed' && c.review).map((c) => advanceCase(c.id)),
  ]);
  for (const { reason } of results.filter((r) => r.status === 'rejected')) console.error('checking a case:', reason.message);
}
