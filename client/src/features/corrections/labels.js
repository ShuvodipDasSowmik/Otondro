/** Plain words for the officer-correction codes in docs/api-contract.md. */
export const reasonLabels = {
  SHOULD_NOT_FREEZE: 'Should not have been frozen',
  WRONG_ACCOUNT: 'Wrong account',
  WRONG_AMOUNT: 'Wrong amount',
  MISSED_FREEZE: 'A freeze was missed',
  TOO_SLOW: 'Too slow',
  WRONG_RELEASE: 'Freeze should not have been lifted',
  WRONG_REFUSAL: 'Request should not have been refused',
  WRONG_DOCUMENT: 'Wrong rule document',
  WRONG_OUTCOME: 'Wrong outcome',
}

export const shouldHaveLabels = {
  FREEZE: 'Frozen the money',
  TEMPORARY_FREEZE: 'Placed a temporary freeze',
  ASK_PROOF: 'Asked for more proof',
  WATCH: 'Watched the account',
  RELEASE: 'Released the money',
  KEEP_FREEZE: 'Kept the freeze',
  CLOSE: 'Closed the case',
  OTHER: 'Done something else',
}

// effect -> [pill label, icon, tone, what it does to a similar case]
export const effects = {
  CAUTION: ['Caution', 'shield', 'bg-warning-tint text-warning', 'Handled more carefully: nothing permanent while unsure, and more proof is asked for.'],
  URGENCY: ['Urgency', 'clock', 'bg-danger-tint text-danger', 'Marked urgent: the account is watched and missing proof is asked for at once. Bank rules still decide what can be frozen.'],
  NOTE: ['Note only', 'file', 'bg-sunk text-ink', 'Shown to the AI judge and the officer only. No step changes because of it.'],
}

export const isMigrationPending = (error) => error?.code === 'MIGRATION_PENDING'
export const MIGRATION_TITLE = 'Reviews open once the database is updated'
export const MIGRATION_BODY = 'Nothing is lost, and cases keep running as usual.'
