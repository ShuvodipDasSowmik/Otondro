// Which payments were stolen? Callers name one of three payments, or none, and sometimes the wrong amount.
// Plain rules, so the same facts always give the same answer. The AI is never asked.
const TOLERANCE = 0.02; // "60 hajar" for 59,500
const SAME_TIME_MS = 30 * 60_000;
const MOST_SUGGESTIONS = 10; // 2^10 groups is the most we try

const sum = (payments) => payments.reduce((total, p) => total + p.amount, 0);
const refsOf = (payments) => payments.map((p) => p.ref);
const taka = (amount) => `${amount.toLocaleString('en-US')} taka`;
const fits = (amount, target) => Math.abs(amount - target) <= TOLERANCE * target;

// The smallest group of payments with this sum.
function groupWithSum(payments, target) {
  const few = payments.slice(0, MOST_SUGGESTIONS);
  let best = null;
  for (let mask = 1; mask < 2 ** few.length; mask++) {
    const group = few.filter((_, i) => mask & (1 << i));
    if (fits(sum(group), target) && (!best || group.length < best.length)) best = group;
  }
  return best;
}

// named: payments the caller named ({ ref, amount, at }). suggestions: unusual payments that left the same accounts.
// sure: ids that were counted as stolen before. People also mention payments that have nothing to do with the theft.
// Returns { refs, unsure }: unsure says in words what we could not settle, or is null.
export function chooseStolen({ named, suggestions, amounts, sure = [] }) {
  const total = sum(named);
  const others = suggestions.filter((s) => !named.some((n) => n.ref === s.ref));

  if (named.length) {
    if (amounts.some((amount) => fits(total, amount))) return { refs: refsOf(named), unsure: null };
    for (const amount of amounts.filter((a) => a > total)) {
      const rest = groupWithSum(others, amount - total);
      if (rest) return { refs: refsOf([...named, ...rest]), unsure: null };
    }
    const before = named.filter((n) => sure.includes(n.ref));
    const fitted = amounts.some((amount) => fits(sum(before), amount));
    if (before.length && before.length < named.length && amounts.length && (fitted || total > Math.max(...amounts))) {
      const extra = refsOf(named.filter((n) => !before.includes(n)));
      return { refs: refsOf(before), unsure: `The caller also named ${extra.join(', ')}, which does not fit the amount they lost.` };
    }
    if (amounts.length) {
      return {
        refs: refsOf(named),
        unsure: `The caller speaks of ${amounts.map(taka).join(' or ')}, but the payment they named is ${taka(total)}.`,
      };
    }
    const near = others.filter((s) => named.some((n) => Math.abs(Date.parse(s.at) - Date.parse(n.at)) <= SAME_TIME_MS));
    return {
      refs: refsOf([...named, ...near]),
      unsure: near.length ? 'The caller did not name every payment. Similar ones from the same half hour were added.' : null,
    };
  }

  for (const amount of amounts) {
    const group = groupWithSum(others, amount);
    if (group) return { refs: refsOf(group), unsure: null };
  }
  if (!amounts.length && others.length === 1) {
    return { refs: refsOf(others), unsure: 'The caller named no payment or amount. This is the only unusual one.' };
  }
  return { refs: [], unsure: 'We could not find out which payment the caller means.' };
}
