// PART A (engine teammate): intake + investigation. F6 reading, identity (R57), F8 linking, F9 tracing, F10 caller answers.
// Each function returns the caseId to advance (or null when there is nothing to decide, e.g. a question answered directly).
// Stubs: replace the bodies. Keep signatures.

/** MESSAGE. Read it (Light LLM + regex) → Reading. QUESTION/SPAM with no case → call answerMessage() (Part B) and return null.
 *  Otherwise check identity, then link to an open case (same victim, same transfer, same receiving account → O1)
 *  or open one with openCase(); add the reading to the case; start the first look-ups (transfer_ref, victim account). */
export async function intakeMessage(event, ctx) {
  return ctx.caseId ?? null;
}

/** CALLER_UPDATE. Read the answer text and attachments (readPdf for PDFs), store it as evidence with its evidence_id. */
export async function onCallerUpdate(event, ctx) {
  return ctx.caseId ?? null;
}

/** TRANSFER_SEEN and ACTION_RESULT (WATCH_ACCOUNT, ASK_CALLER, SEND_CODE, LIST_REQUESTS results):
 *  extend the trail (look up new receiving accounts, watch them), record answers. */
export async function onInvestigationResult(event, ctx) {
  return ctx.caseId ?? null;
}
