// Nothing waits forever. Called every few seconds for each run: moves cases on when a deadline passes,
// and repeats what a failure or a restart left undone.
import { query } from '../../db.js';
import { cityNow } from '../cityClock.js';
import { isReading, startReadingFiles, unreadFiles } from './callerAnswers.js';
import { loadCase, toCaseFile } from './caseFile.js';
import { advanceCase } from './orchestrator.js';
import { forgetRecords, traceCase, watchHolders } from './traceMoney.js';

const told = new Map(); // case -> what we already acted on

async function checkCase(caseId) {
  const row = await loadCase(caseId);
  if (!row.investigation) return; // its message is still being handled
  if (!isReading(caseId) && unreadFiles(row).length) startReadingFiles(caseId);

  const { trace } = row.investigation;
  if (trace) await watchHolders(caseId, trace, cityNow(row.run_pk));
  else await traceCase(caseId);

  const known = told.get(caseId) ?? told.set(caseId, new Set()).get(caseId);
  const { deadlines, freezes } = toCaseFile(row);
  const news = [
    ...deadlines.filter((d) => d.passed).map((d) => `${d.kind} ${d.at}`),
    ...freezes.filter((f) => f.status === 'ACTIVE').map((f) => `${f.freezeId} ACTIVE`), // no event says that it started
  ].filter((item) => !known.has(item));
  if (trace && !news.length) return;
  await advanceCase(caseId);
  news.forEach((item) => known.add(item)); // after it worked, so that a failure is tried again
}

export async function checkDeadlines({ id: runPk }) {
  if (!cityNow(runPk)) return;
  const { rows } = await query('SELECT id, status FROM cases WHERE run_pk = $1', [runPk]);
  for (const { id } of rows.filter((c) => c.status !== 'open')) {
    forgetRecords(id);
    told.delete(id);
  }
  const open = rows.filter((c) => c.status === 'open');
  const results = await Promise.allSettled(open.map((c) => checkCase(c.id)));
  for (const { reason } of results.filter((r) => r.status === 'rejected')) console.error('checking a case:', reason.message);
}
