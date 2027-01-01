// PART B (decision + action): one step of a case: buildCaseFile (A) → decide → checkPlan → executePlan (B).
// One step per case at a time; a burst of events leads to one more step, not many.
import { checkPlan, executePlan } from './actions.js';
import { buildCaseFile } from './caseFile.js';
import { decide } from './decide.js';
import { coalesce } from './locks.js';

/** Not re-entrant: never await it from inside a step of the same case. */
export function advanceCase(caseId) {
  return coalesce(caseId, async () => {
    const file = await buildCaseFile(caseId);
    const plan = await decide(file);
    const checked = checkPlan(file, plan, {}); // Part B: pass the rule sheets of the banks involved
    await executePlan(file, checked.plan);
  });
}
