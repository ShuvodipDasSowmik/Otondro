// PART B (decision + action): one step of a case: build the CaseFile (A) → decide (B) → check + carry out (B).
// Runs inside the case's lane in the event worker, so two events of one case never decide at the same time.
import { buildCaseFile } from './caseFile.js';
import { decide } from './decide.js';
import { executePlan } from './actions.js';

export async function advanceCase(caseId, { trigger, eventN } = {}) {
  const file = await buildCaseFile(caseId);
  if (file.status === 'closed') return;
  const plan = await decide(file);
  await executePlan(file, plan);
}
