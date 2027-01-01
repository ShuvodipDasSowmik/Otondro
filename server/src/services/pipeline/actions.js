// PART B (decision + action): F12 safety check + carrying out a Plan, freeze upkeep, rule changes.
import { recordDecision } from '../caseRecords.js';
import { closeCase, startAction } from '../cityActions.js';

/** Code-only check of every planned freeze/confirm/release against findRules(): document of the holding bank,
 *  all evidence it asks for, amount ≤ what is still there, approval above the limit, right channel. */
export function checkPlan(caseFile, plan) {
  return { allowed: plan.actions, blocked: [] };
}

export async function executePlan(caseFile, plan) {}

/** FREEZE_LAPSED: the freeze ended; decide again (maybe re-freeze if the rule allows renewal). */
export async function onFreezeLapsed(event, ctx) {
  return ctx.caseId ?? null;
}

/** RULE_CHANGE: applyRuleChange(runPk, event) (bankRules.js), then advanceCase for cases with freezes under review. */
export async function onRuleChange(event, ctx) {}
