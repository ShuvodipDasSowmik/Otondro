// F8 and O1: does a message belong to a case we have, and which cases are connected?
import { query } from '../../db.js';
import { addStep, updateCase } from '../caseRecords.js';
import { addMessageToCase, openCase } from '../cityActions.js';
import { withRunLock } from './locks.js';
import { saveInvestigation } from './traceMoney.js';

const SIMILAR = 0.1;

// "Rahima Khatun", "rohima khatoon" and "Mrs. Rahima" are the same person. Spelling differs mostly in the vowels.
// Only used together with a similar amount.
const TITLES = new Set(['mr', 'mrs', 'ms', 'md', 'mst', 'dr']);
const skeletons = (name) => (name ?? '').toLowerCase().split(/[^\p{L}]+/u)
  .filter((word) => word.length > 1 && !TITLES.has(word))
  .map((word) => word.replace(/([bcdfgjkpstz])h/g, '$1')) // Akhtar, Akter
  .map((word) => (word[0] + word.slice(1).replace(/[aeiouy]/g, '')).replace(/(.)\1+/g, '$1'));
export function sameName(a, b) {
  const [few, many] = [skeletons(a), skeletons(b)].sort((x, y) => x.length - y.length);
  return few.length > 0 && few.every((word) => many.includes(word));
}

const similar = (some, others) => some.some((a) => others.some((b) => Math.abs(a - b) <= SIMILAR * Math.max(a, b)));
const overlap = (some, others) => some.some((value) => others.includes(value));

// Both sides have the same shape: { kind, reported, own, amounts, victimName, freezeId }.
function isSameMatter(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'RELEASE_REQUEST') return a.freezeId ? a.freezeId === b.freezeId : overlap(a.own, b.own);
  if (overlap(a.reported, b.reported)) return true;
  if (a.reported.length && b.reported.length) return false; // two different thefts
  return overlap(a.own, b.own) || (sameName(a.victimName, b.victimName) && similar(a.amounts, b.amounts));
}

// An open case comes before a closed one.
export const chooseCase = (cases, matter) =>
  [...cases].sort((a, b) => (a.status === 'closed') - (b.status === 'closed')).find((c) => isSameMatter(c.matter, matter)) ?? null;

export const matterOf = (kind, investigation) => {
  const { reported = [], own = [], claimed = {}, trace } = investigation ?? {};
  const stolen = (trace?.stolen ?? []).reduce((total, t) => total + t.amount, 0);
  return {
    kind, reported, own,
    amounts: [...(claimed.amounts ?? []), stolen].filter(Boolean),
    victimName: claimed.victimName ?? null,
    freezeId: trace?.releaseTarget?.freezeId ?? null,
  };
};

// Joins the case of the same matter, or opens one. Returns { caseId, joined, duplicateOf }.
// Inside one lock, because two people can report one theft at the same moment.
export const linkMessage = (event, { runPk, caseId }, { kind, title, investigation }) =>
  withRunLock(runPk, async () => {
    const { rows } = await query(
      'SELECT id, kind, status, investigation FROM cases WHERE run_pk = $1 AND investigation IS NOT NULL ORDER BY created_at',
      [runPk],
    );
    if (caseId) { // stopped in the middle last time
      const known = rows.find((c) => c.id === caseId);
      if (!known) await saveInvestigation(caseId, investigation);
      else await joinFacts(known, investigation); // changes nothing if they are already in
      const { rows: [first] } = await query('SELECT city_message_id AS id FROM case_messages WHERE case_id = $1 ORDER BY id LIMIT 1', [caseId]);
      return { caseId, joined: first?.id !== event.id, duplicateOf: null };
    }
    const found = chooseCase(rows.map((c) => ({ ...c, matter: matterOf(c.kind, c.investigation) })), matterOf(kind, investigation));
    if (found?.status === 'open') {
      await addMessageToCase(found.id, event.id);
      await joinFacts(found, investigation);
      return { caseId: found.id, joined: true, duplicateOf: null };
    }
    // The city takes no new messages in a closed case. If that one never found the payment, this report is the first useful one.
    const settled = found && (found.kind === 'RELEASE_REQUEST' || found.investigation.reported.length > 0);
    const duplicateOf = settled ? found.id : null;
    const opened = await openCase({ runPk, messageIds: [event.id], title, kind, banks: [event.bank] });
    await saveInvestigation(opened.id, { ...investigation, duplicateOf });
    return { caseId: opened.id, joined: false, duplicateOf };
  });

// The first case may know only a name and an amount, until the victim writes.
async function joinFacts({ id, investigation: old }, fresh) {
  const learned = !old.reported.length && fresh.reported.length > 0;
  await saveInvestigation(id, {
    claimed: {
      victimName: old.claimed.victimName ?? fresh.claimed.victimName,
      amounts: [...new Set([...old.claimed.amounts, ...fresh.claimed.amounts])],
    },
    ...(learned && {
      reported: fresh.reported, own: fresh.own, victimAccount: fresh.victimAccount, unsure: fresh.unsure,
      ...(fresh.trace && { trace: fresh.trace }),
    }),
  });
}

// Two thefts whose money reached the same account (O1). Honest shops connect nobody.
export async function linkSharedAccounts(caseId) {
  const { rows } = await query(
    `WITH mine AS (
       SELECT c.id, c.run_pk, a->>'accountId' AS account
       FROM cases c, jsonb_array_elements(c.investigation->'trace'->'accounts') a
       WHERE c.id = $1 AND a->>'shop' <> 'yes'
     ), shared AS (
       SELECT DISTINCT o.id AS other, mine.id AS self, mine.account
       FROM mine JOIN cases o ON o.run_pk = mine.run_pk AND o.id <> mine.id,
         jsonb_array_elements(o.investigation->'trace'->'accounts') a
       WHERE a->>'accountId' = mine.account
     )
     INSERT INTO case_links (case_a, case_b, account_id, reason)
     SELECT LEAST(self, other), GREATEST(self, other), account, 'Stolen money of both cases reached this account' FROM shared
     ON CONFLICT DO NOTHING RETURNING case_a, case_b, account_id`,
    [caseId],
  );
  await Promise.all(rows.flatMap((link) => [link.case_a, link.case_b].flatMap((id) => [
    updateCase(id, { addFlags: ['linked'] }),
    addStep(id, {
      actor: 'system', title: 'Connected with another case', evidenceIds: [link.account_id],
      detail: `Stolen money of both cases reached ${link.account_id}.`,
      data: { otherCase: id === link.case_a ? link.case_b : link.case_a },
    }),
  ])));
}
