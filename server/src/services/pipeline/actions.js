// PART B (decision + action): F12 safety check, carrying out a Plan, freeze upkeep, rule changes.

/**
 * Code-only check of every planned freeze/confirm/release against the rule sheets.
 * Stub: passes the decision on but no action and no closing, so nothing unchecked is ever sent.
 * @returns {{plan: object, blocked: {action: object, reason: string}[]}}
 */
export function checkPlan(caseFile, plan, sheets) {
  return { plan: { ...plan, actions: [], close: null }, blocked: [] };
}

export async function executePlan(caseFile, plan) {}

/** FREEZE_LAPSED: decide again. Returns the case id to advance, or null. */
export async function onFreezeLapsed(event, ctx) {
  return ctx.caseId ?? null;
}

/** RULE_CHANGE: apply the change, new rule sheet, then advanceCase for the affected cases itself. */
export async function onRuleChange(event, ctx) {}
