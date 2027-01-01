// Connects the case pipeline to the event worker. Switched on with PIPELINE=on.
import { onEvent, onSweep } from '../eventWorker.js';
import { onCallerUpdate } from './callerAnswers.js';
import { checkDeadlines } from './deadlines.js';
import { intakeMessage, onInvestigationResult } from './intake.js';
import { advanceCase, onFreezeLapsed, onRuleChange } from './orchestrator.js';

// A handler brings the facts up to date, then the case moves on.
const thenAdvance = (handler) => async (event, ctx) => {
  await handler(event, ctx);
  if (ctx.caseId) await advanceCase(ctx.caseId);
};

export function registerPipeline() {
  onEvent('MESSAGE', async (event, ctx) => {
    const caseId = await intakeMessage(event, ctx);
    if (caseId) await advanceCase(caseId);
  });
  onEvent('CALLER_UPDATE', thenAdvance(onCallerUpdate));
  onEvent('TRANSFER_SEEN', thenAdvance(onInvestigationResult));
  onEvent('ACTION_RESULT', thenAdvance(onInvestigationResult));
  onEvent('FREEZE_LAPSED', thenAdvance(onFreezeLapsed));
  onEvent('RULE_CHANGE', onRuleChange); // moves every open case of that bank on by itself
  onSweep(checkDeadlines);
}
