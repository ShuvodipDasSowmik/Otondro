// PART A (intake + investigation): F8/O1, link a message to a case or open one (inside withRunLock).

/** @returns {Promise<string|null>} case id, or null if the message needs no case. */
export async function linkMessage(event, ctx, reading) {
  return ctx.caseId ?? null;
}
