import StatusPill from '../../components/StatusPill.jsx'
import { humanize } from '../documents/format.js'
import { cityTime } from './format.js'

const ended = ['LAPSED', 'RELEASED', 'REJECTED']

/** Money is held now. UNDER_REVIEW still holds it until the bank confirms or releases. */
export const isHeld = (f) => f.status === 'ACTIVE' || f.status === 'UNDER_REVIEW'
export const isEnded = (f) => ended.includes(f.status)
export const isTemporary = (f) => isHeld(f) && f.kind === 'TEMPORARY'
export const heldTotal = (freezes) => freezes.filter(isHeld).reduce((sum, f) => sum + f.amount, 0)

// Temporary first (soonest to end at the top), then other held ones, then history.
const rank = (f) => (isTemporary(f) ? 0 : isEnded(f) ? 2 : 1)
export const byUrgency = (a, b) => rank(a) - rank(b) || String(a.expiresCityAt ?? '').localeCompare(String(b.expiresCityAt ?? ''))

/** The soonest-ending temporary freeze of each case, as { [caseId]: expiresCityAt | '' }. */
export function temporaryByCase(freezes) {
  const ends = {}
  for (const f of [...freezes].sort(byUrgency)) {
    if (f.caseId && isTemporary(f) && !(f.caseId in ends)) ends[f.caseId] = f.expiresCityAt ?? ''
  }
  return ends
}

export function FreezeState({ freeze }) {
  const ends = cityTime(freeze.expiresCityAt)
  if (isTemporary(freeze)) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <StatusPill status="temporary">{ends ? `Temporary, ends ${ends}` : 'Temporary'}</StatusPill>
        {freeze.status === 'UNDER_REVIEW' && <StatusPill status="pending">Under review</StatusPill>}
      </span>
    )
  }
  if (freeze.status === 'ACTIVE') return <StatusPill status="frozen">Confirmed</StatusPill>
  if (freeze.status === 'UNDER_REVIEW') return <StatusPill status="pending">Held, under review</StatusPill>
  if (freeze.status === 'RELEASED') return <StatusPill status="released" />
  if (freeze.status === 'REJECTED') return <StatusPill status="rejected" />
  if (freeze.status === 'LAPSED') return <StatusPill status="none">Lapsed</StatusPill>
  return <StatusPill status="pending">{humanize(freeze.status)}</StatusPill>
}
