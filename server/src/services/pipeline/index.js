// Shared: wires the case pipeline into the event worker. src/index.js calls registerPipeline() when PIPELINE=on.
// Built-in handlers (runEvents.js) have already stored the event and updated actions/freezes; ctx.caseId is set
// when the event belongs to a case. Each handler may run twice for one event: keep everything idempotent.
import { onEvent, onSweep } from '../eventWorker.js';
import { intakeMessage, onCallerUpdate, onInvestigationResult } from './intake.js'; // Part A
import { checkDeadlines } from './deadlines.js'; // Part A
import { onFreezeLapsed, onRuleChange } from './actions.js'; // Part B
import { advanceCase } from './orchestrator.js'; // Part B

const thenAdvance = (fn) => async (event, ctx) => {
  const caseId = (await fn(event, ctx)) ?? ctx.caseId;
  if (caseId) await advanceCase(caseId);
};

let registered = false;

export function registerPipeline() {
  if (registered) return;
  registered = true;
  onEvent('MESSAGE', thenAdvance(intakeMessage)); // A: read, check identity, link or open a case (or just reply)
  onEvent('CALLER_UPDATE', thenAdvance(onCallerUpdate)); // A: read the answer and any PDF, add evidence
  onEvent('TRANSFER_SEEN', thenAdvance(onInvestigationResult)); // A: extend the money trail
  onEvent('ACTION_RESULT', thenAdvance(onInvestigationResult)); // A: watch/ask/code results
  onEvent('FREEZE_LAPSED', thenAdvance(async (event, ctx) => {
    await onInvestigationResult(event, ctx); // A: the money can move again, so look where it is
    return onFreezeLapsed(event, ctx); // B
  }));
  onEvent('RULE_CHANGE', onRuleChange); // B: new rules, then advanceCase for the affected cases
  onSweep(checkDeadlines); // A: every 10 s for each active run
}
