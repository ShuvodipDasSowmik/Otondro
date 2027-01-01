// F10: the first question, and what we learn from answers and files. Everything a caller sends is a claim.
import { query } from '../../db.js';
import { addStep, recordFailure, resolveFailures } from '../caseRecords.js';
import { startAction } from '../cityActions.js';
import { getRunFile } from '../cityClient.js';
import { extractFields, readPdf } from '../pdfText.js';
import { filesOf, loadCase } from './caseFile.js';
import { advanceCase } from './orchestrator.js';
import { findAmounts } from './readMessage.js';
import { traceCase } from './traceMoney.js';

const FIRST_QUESTION = { THEFT: 'HOW_IT_HAPPENED', RELEASE_REQUEST: 'SOURCE_OF_MONEY' };
const MAX_TEXT = 3000; // of a file, for the judge
const MAX_TRIES = 3;
const FAILED = 'file_failed'; // failures.kind

// Several banks want the caller's own statement, and only an answer to a question counts. So we ask at once.
export const askFirstQuestion = (caseId, kind, messageId) =>
  startAction(
    caseId, { type: 'ASK_CALLER', info: FIRST_QUESTION[kind], message_id: messageId },
    `ask:${FIRST_QUESTION[kind]}:${messageId}`,
  );

// New payments or amounts can change what was stolen.
async function useClaims(caseId, { transferRefs, amounts }) {
  const { rows } = await query(`SELECT investigation FROM cases WHERE id = $1 AND kind = 'THEFT'`, [caseId]);
  if (!rows[0]?.investigation) return;
  const { reported, claimed } = rows[0].investigation;
  const refs = transferRefs.filter((ref) => !reported.includes(ref));
  const isNews = refs.length || (!reported.length && amounts.some((a) => !claimed.amounts.includes(a)));
  if (isNews) await traceCase(caseId, { claims: { refs, amounts } });
}

// An answer to a question (ACTION_RESULT) or one that came later (CALLER_UPDATE).
export async function useAnswer(caseId, { info, text = '', attachments = [] }) {
  if (info !== 'ONE_TIME_CODE') {
    await useClaims(caseId, { transferRefs: extractFields(text).transferRefs, amounts: findAmounts(text) });
  }
  if (attachments.length) startReadingFiles(caseId);
}

export async function onCallerUpdate(event, { caseId }) {
  if (caseId) await useAnswer(caseId, event);
}

// ---------- Files ----------
const reading = new Map(); // case -> promise
const tries = new Map(); // case + file -> times it failed

// A scan can take many seconds, so nobody waits for it. What is left unread, the deadline check starts again.
export function startReadingFiles(caseId) {
  const work = (reading.get(caseId) ?? Promise.resolve())
    .then(() => readFiles(caseId))
    .catch((err) => console.error('reading files of a case:', err.message))
    .finally(() => {
      if (reading.get(caseId) === work) reading.delete(caseId);
    });
  reading.set(caseId, work);
  return work;
}

export const unreadFiles = (row) =>
  filesOf(row).filter((file) => !row.investigation?.files?.[file.id] && (tries.get(`${row.id}:${file.id}`) ?? 0) < MAX_TRIES);
export const isReading = (caseId) => reading.has(caseId);

async function readFiles(caseId) {
  const row = await loadCase(caseId);
  const files = unreadFiles(row);
  for (const file of files) await readFile(row, file);
  if (files.length) await advanceCase(caseId);
}

async function readFile({ id: caseId, run_pk: runPk, run_id: runId }, { id: fileId, name }) {
  try {
    const { text, fields, via, confidence } = await readPdf(await getRunFile(runId, fileId), { runPk, caseId, purpose: 'caller' });
    await query(
      `UPDATE cases SET investigation = jsonb_set(COALESCE(investigation, '{}'), '{files}',
         COALESCE(investigation->'files', '{}') || $2::jsonb) WHERE id = $1`,
      [caseId, JSON.stringify({ [fileId]: { fields, via, confidence, text: text.slice(0, MAX_TEXT) } })],
    );
    await addStep(caseId, {
      actor: 'system', title: `Read the file ${name}`, evidenceIds: [fileId], confidence, unsure: confidence < 0.8,
      detail: [...fields.transferRefs, ...fields.amounts.map((a) => `${a.toLocaleString('en-US')} taka`)].join(', ') || 'No payment id or amount found in it.',
      data: { via },
    });
    await resolveFailures({ runPk, caseId, kind: FAILED });
    await useClaims(caseId, { transferRefs: fields.transferRefs, amounts: fields.amounts });
  } catch (err) {
    const key = `${caseId}:${fileId}`;
    tries.set(key, (tries.get(key) ?? 0) + 1);
    await recordFailure({ runPk, caseId, kind: FAILED, detail: `File ${fileId}: ${err.message}` });
  }
}
