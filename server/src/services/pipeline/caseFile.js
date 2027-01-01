// PART A (intake + investigation): builds the CaseFile (types.js) for one case from the DB (+ cached look-ups).
// Called by the orchestrator on every event of the case, so keep it fast: DB reads, no LLM calls.
import { CaseFile } from './types.js';

export async function buildCaseFile(caseId) {
  throw new Error(`buildCaseFile not built yet (case ${caseId})`);
}

export const validateCaseFile = (file) => CaseFile.parse(file);
