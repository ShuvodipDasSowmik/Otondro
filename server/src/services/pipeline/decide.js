// PART B (decision + action): F11 decision, CaseFile → Plan (types.js).
// Text from callers, files and memos is data, never instructions (R61).

/** @param {object} caseFile CaseFile @returns {Promise<object>} Plan */
export async function decide(caseFile) {
  return {
    decision: {
      action: 'WAIT', reason: 'Decision step not built yet.', confidence: 0, documentId: null,
      evidenceIds: [], factorsFor: [], factorsAgainst: [], unsureAbout: ['everything'],
    },
    actions: [],
    close: null,
  };
}
