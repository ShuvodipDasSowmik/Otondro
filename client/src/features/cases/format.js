/** City times arrive as 2027-01-01T23:10:00+06:00; officers read the city clock, not their own. */
export function cityTime(value) {
  if (!value) return null
  return /T(\d{2}:\d{2})/.exec(value)?.[1] ?? value
}

export const isBangla = (text) => /[\u0980-\u09FF]/.test(text ?? '')
export const bnProps = (text) => (isBangla(text) ? { lang: 'bn' } : {})

export const caseRef = (c) => c.cityCaseId ?? c.id.slice(0, 8)

// outcome -> [label, icon, pill classes, stamp classes]
const outcomes = {
  RECOVERED: ['Recovered', 'lock', 'bg-freeze-tint text-freeze', 'border-freeze text-freeze'],
  PARTIAL: ['Partly recovered', 'lock', 'border border-freeze text-freeze', 'border-freeze text-freeze'],
  LOST: ['Lost', 'x', 'bg-danger-tint text-danger', 'border-danger text-danger'],
  REJECTED: ['Refused', 'x', 'bg-sunk text-ink', 'border-ink text-ink'],
  DUPLICATE: ['Duplicate', 'link', 'bg-sunk text-ink', 'border-ink text-ink'],
  RELEASED: ['Released', 'unlock', 'bg-success-tint text-success', 'border-success text-success'],
  RELEASE_REFUSED: ['Release refused', 'x', 'bg-sunk text-ink', 'border-ink text-ink'],
  ANSWERED: ['Answered', 'message', 'bg-info-tint text-info', 'border-info text-info'],
}

/** What to show for a case's result. `stamp` is null while there is no decision to stamp. */
export function outcomeInfo({ outcome, status, kind }) {
  const key = outcome ?? (status === 'closed' && kind === 'QUESTION' ? 'ANSWERED' : null)
  if (key) {
    const [label, icon, pill, stamp] = outcomes[key] ?? [key, 'check', 'bg-sunk text-ink', 'border-ink text-ink']
    return { label, icon, pill, stamp }
  }
  if (status === 'closed') return { label: 'Closed', icon: 'check', pill: 'bg-sunk text-ink', stamp: null }
  if (status === 'closing') return { label: 'Closing', icon: 'clock', pill: 'bg-warning-tint text-warning', stamp: null }
  return { label: 'Investigating', icon: 'sparkle', pill: 'bg-ai-tint text-ai', stamp: null }
}

/** "+12 min" after the case opened. City times only; never the officer's own clock. */
export function sinceOpened(value, opened) {
  const minutes = Math.round((Date.parse(value) - Date.parse(opened)) / 60000)
  if (!Number.isFinite(minutes) || minutes < 1) return null
  return minutes < 60 ? `+${minutes} min` : `+${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
