// PART A (intake + investigation): entry points for events that bring new facts (F6, F8, F10).

/** MESSAGE. readMessage → identity check → linkMessage → first look-ups. Returns the case id, or null if none is needed. */
export async function intakeMessage(event, ctx) {
  return ctx.caseId ?? null;
}

/** CALLER_UPDATE. Read the answer and attachments and save them as evidence. Returns nothing. */
export async function onCallerUpdate(event, ctx) {}

/** TRANSFER_SEEN and ACTION_RESULT: extend the money trail and record answers. Returns nothing. */
export async function onInvestigationResult(event, ctx) {}
