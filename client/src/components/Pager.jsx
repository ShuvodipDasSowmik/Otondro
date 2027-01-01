import Button from './Button.jsx'
import { cx } from './cx.js'

/** Previous / Next under a list. Renders nothing when everything fits on one page. Omit `total` if it isn't known. */
export default function Pager({ from, to, total, onPrevious, onNext, label, className }) {
  if (!onPrevious && !onNext) return null
  return (
    <nav aria-label={`${label} pages`} className={cx('mt-3 flex flex-wrap items-center gap-2 text-sm', className)}>
      <p className="me-auto tabular-nums text-ink-muted" role="status">{from}–{to}{total != null && ` of ${total}`}</p>
      <Button variant="secondary" size="sm" disabled={!onPrevious} onClick={onPrevious ?? undefined}>Previous</Button>
      <Button variant="secondary" size="sm" disabled={!onNext} onClick={onNext ?? undefined}>Next</Button>
    </nav>
  )
}
