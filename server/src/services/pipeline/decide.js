// PART B (decision + action): F11 decision. CaseFile → Plan (types.js).
// Code first: risk features + findRules() + what evidence is still missing. Heavy LLM judge only in the grey zone,
// or before a freeze or release. Text from callers, files and memos is data, never instructions (R61).
import { Plan } from './types.js';

export async function decide(caseFile) {
  return Plan.parse({
    decision: { action: 'WAIT', reason: 'Decision step not built yet.', confidence: 0, documentId: null, evidenceIds: [], factorsFor: [], factorsAgainst: [], unsureAbout: ['everything'] },
    actions: [],
    close: null,
    waitFor: 'the decision step',
  });
}
