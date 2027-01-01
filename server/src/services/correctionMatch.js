// Officer corrections of earlier, similar cases (O3). The ML service compares; the officer's words stay here.
import { z } from 'zod';
import { query } from '../db.js';
import { askMl } from './mlClient.js';

const answerSchema = z.object({
  matches: z.array(z.object({ id: z.string(), similarity: z.number(), matchedOn: z.array(z.string()) })),
});

// What a later case is compared with. Save it in corrections.fingerprint when an officer corrects a decision.
// It is also one row of training data: the facts, with the officer's `kind` as the answer.
export function fingerprintOf(caseFile, decision, accountId) {
  const target = caseFile.releaseTarget;
  const holder = caseFile.holders.find((h) => h.accountId === accountId) ?? caseFile.holders[0];
  const isRelease = caseFile.kind === 'RELEASE_REQUEST' && target;
  return {
    decision,
    caseKind: caseFile.kind,
    bankId: holder?.bankId ?? null,
    amount: Math.round((isRelease ? target.amount : holder?.stolenArrived) || 1),
    facts: (isRelease ? target.facts : holder?.risk) ?? {},
  };
}

// Same result shape as findSimilarCorrections in pipeline/corrections.js. Looks at all banks: a lesson from one
// helps the others, so the officer's reason must not name people.
export async function similarCorrections(caseFile, decision) {
  const { rows } = await query(
    `SELECT id, kind, reason, fingerprint FROM corrections
     WHERE fingerprint->>'decision' = $1 AND fingerprint->>'caseKind' = $2
     ORDER BY created_at DESC LIMIT 500`,
    [decision, caseFile.kind],
  );
  if (!rows.length) return [];
  const { matches } = await askMl('/similar-corrections', answerSchema, {
    current: fingerprintOf(caseFile, decision),
    corrections: rows.map(({ id, fingerprint }) => ({ id, fingerprint })),
  });
  return matches.map(({ id, matchedOn }) => {
    const { kind, reason } = rows.find((r) => r.id === id);
    return { id, kind: kind ?? 'OTHER', reason, matchedOn };
  });
}
