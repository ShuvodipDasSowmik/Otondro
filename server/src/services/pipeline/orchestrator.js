// Part B. PLACEHOLDER: the order is the agreed one, the events below still need their work (B5).
import { executePlan, checkPlan } from './actions.js';
import { buildCaseFile } from './caseFile.js';
import { decide } from './decide.js';
import { withCaseLock } from './locks.js';

export const advanceCase = (caseId) =>
  withCaseLock(caseId, async () => {
    const caseFile = await buildCaseFile(caseId);
    const { plan } = await checkPlan(caseFile, await decide(caseFile));
    await executePlan(caseFile, plan);
  });

export async function onFreezeLapsed() {}
export async function onRuleChange() {}
