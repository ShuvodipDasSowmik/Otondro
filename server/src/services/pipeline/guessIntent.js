// When the AI can't read a message, the bank records can still show that it is about a freeze.
// Not used when the AI did read it: words say more than records.
const LIVE = new Set(['STARTING', 'ACTIVE', 'UNDER_REVIEW']);
const TOLERANCE = 0.05; // "8 hajar" for 8,150

const agree = (a, b) => Math.abs(a - b) <= TOLERANCE * Math.max(a, b);

// reading: what code guessed from the text. accounts: the caller's own, from the login. records: what we looked up.
export function guessIntent(reading, accounts, records) {
  // Money that left one of their accounts is what they write about, even if another amount is frozen.
  const namesAPayment = reading.transferRefs.some((ref) => accounts.includes(records.transfers.get(ref)?.from_account));
  if (namesAPayment) return reading;

  const freezes = accounts.flatMap((id) => records.accounts.get(id)?.account.freezes ?? []).filter((f) => LIVE.has(f.status));
  const freeze = freezes.find((f) => reading.amounts.some((amount) => agree(amount, f.amount)));
  if (!freeze) return reading;
  return {
    ...reading,
    intents: ['RELEASE'],
    summary: `${reading.summary} The bank holds ${freeze.amount.toLocaleString('en-US')} taka in the caller's account, the amount they name.`,
  };
}
