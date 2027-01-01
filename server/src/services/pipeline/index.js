// Wires the case pipeline into the event worker. Imported once by src/index.js before startWorker().
// Built-in handlers (runEvents.js) have already stored the event and updated actions/freezes; ctx.caseId is set
// when the event belongs to a case. Each handler may run twice for one event: keep everything idempotent.
import { onEvent } from '../eventWorker.js';
import { intakeMessage, onCallerUpdate, onInvestigationResult } from './intake.js'; // Part A
import { onFreezeLapsed, onRuleChange } from './actions.js'; // Part B
import { advanceCase } from './orchestrator.js'; // Part B

const thenAdvance = (fn) => async (event, ctx) => {
  const caseId = (await fn(event, ctx)) ?? ctx.caseId;
  if (caseId) await advanceCase(caseId, { trigger: event.kind, eventN: event.n });
};

onEvent('MESSAGE', thenAdvance(intakeMessage)); // A: read, check identity, link or open a case (or answer it without a case)
onEvent('CALLER_UPDATE', thenAdvance(onCallerUpdate)); // A: read the answer and any PDF (readPdf), add evidence
onEvent('TRANSFER_SEEN', thenAdvance(onInvestigationResult)); // A: extend the money trail
onEvent('ACTION_RESULT', thenAdvance(onInvestigationResult)); // A: watch/ask/code results; B's freeze results are already stored
onEvent('FREEZE_LAPSED', thenAdvance(onFreezeLapsed)); // B
onEvent('RULE_CHANGE', onRuleChange); // B: applyRuleChange, then advanceCase for each case with a freeze under review
