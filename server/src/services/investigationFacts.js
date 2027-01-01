// Puts the ML service's answer in the shape of a CaseFile (pipeline/types.js), ready for cases.investigation.
import { investigate } from './investigation.js';
import { maskText } from './phoneMask.js';

const CLAIM_TOLERANCE = 0.05;
const EMPTIED_FIRST = 'DOEL'; // money leaves wallets sooner than bank accounts (CN-03)

const sum = (items) => items.reduce((total, item) => total + item.amount, 0);
const texts = (factors) => factors.map((f) => f.text);

const riskOf = ({ facts, involvement, factorsFor, factorsAgainst, unsureAbout, shop, traceRange }) => ({
  ...facts,
  memos: facts.memos.map(maskText),
  involvement,
  signsOfInvolvement: texts(factorsFor),
  signsOfInnocence: texts(factorsAgainst),
  unsureAbout,
  ...(shop && { shop }),
  ...(traceRange && { stillHereBetween: [traceRange.low, traceRange.high] }),
});

const toHop = ({ ref, from, to, amount, at }) => ({ ref, from, to, amount, at });

export function toInvestigation(answer, reported) {
  const stolen = answer.moneyMap.edges.filter((e) => reported.includes(e.ref));
  const paidByVictim = new Set(stolen.map((e) => e.to));
  const holders = answer.accounts
    // An honest shop where the thief spent money can't be frozen (CN-03). One that the caller accuses stays,
    // so the judge can see that it looks honest.
    .filter((a) => a.shop !== 'yes' || paidByVictim.has(a.accountId))
    .sort((a, b) => (b.bankId === EMPTIED_FIRST) - (a.bankId === EMPTIED_FIRST) || b.stolenLeft - a.stolenLeft)
    .map((a) => ({
      accountId: a.accountId,
      bankId: a.bankId,
      connected: a.connected,
      stolenArrived: a.received,
      stillHere: a.stolenLeft,
      traceRefs: a.evidenceIds,
      checked: true,
      risk: riskOf(a),
    }));
  return {
    methodVersion: answer.methodVersion,
    hops: answer.moneyMap.edges.map(toHop),
    stolenTransfers: stolen.map(toHop),
    stolenTotal: answer.theft.amount,
    holders,
    cashedOut: answer.theft.cashedOut,
    releaseFacts: answer.assessed.map((a) => ({ traceRef: a.ref, accountId: a.accountId, facts: riskOf(a) }))[0] ?? null,
    suggestions: answer.suggestions,
    notFound: answer.notFound,
    complete: answer.complete,
  };
}

// Unusual payments the caller didn't name belong to the theft only if they fit the amount the caller says was lost.
function thatFitTheClaim({ suggestions, moneyMap }, reported, claimed) {
  const named = sum(moneyMap.edges.filter((e) => reported.includes(e.ref)));
  const fits = (total) => claimed.some((c) => Math.abs(total - c) <= CLAIM_TOLERANCE * c);
  if (suggestions.length && fits(named + sum(suggestions))) return suggestions;
  const single = named === 0 ? suggestions.filter((s) => fits(s.amount)) : [];
  return single.length === 1 ? single : [];
}

// The whole of "follow the money" in one call. `claimed`: the amounts in the caller's message.
// A release request gives `assess` (the frozen payment) instead of `reported`.
export async function investigateCase({ reported = [], claimed = [], ...input }) {
  const first = await investigate({ ...input, reported });
  const more = thatFitTheClaim(first, reported, claimed).map((s) => s.ref);
  if (!more.length) return toInvestigation(first, reported);
  const all = [...reported, ...more];
  return toInvestigation(await investigate({ ...input, reported: all }), all);
}
