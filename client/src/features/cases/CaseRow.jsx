import { Link } from 'react-router-dom'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { formatTaka } from '../documents/format.js'
import { FlagPills, OutcomePill, pillClass } from './CaseParts.jsx'
import { bnProps, caseRef, cityTime } from './format.js'

export const caseGrid = 'md:grid-cols-[7rem_minmax(0,1fr)_8rem_10rem]'

/** temporaryEnds: undefined = no temporary freeze, '' = one without an end time. */
export default function CaseRow({ item, temporaryEnds, updated, onOpen }) {
  const title = item.title || item.summary || 'New case'
  const opened = cityTime(item.openedCityAt)
  return (
    <li>
      <Link
        to={`/bank/cases/${encodeURIComponent(item.id)}`}
        data-case={item.id}
        onClick={() => onOpen(item.id)}
        className={cx('grid gap-2 px-4 py-4 transition-colors hover:bg-sunk/60 focus-visible:-outline-offset-2 focus-visible:bg-sunk/60 md:items-center', caseGrid)}
      >
        <span className="font-mono text-sm">
          {caseRef(item)}
          {opened && <span className="text-ink-muted tabular-nums max-md:ms-2 md:block">{opened}</span>}
        </span>
        <span className="min-w-0 break-words">
          <span className="block font-medium" {...bnProps(title)}>{title}</span>
          {item.title && item.summary && item.summary !== item.title && (
            <span className="mt-0.5 block max-w-[68ch] text-sm text-ink-muted line-clamp-2" {...bnProps(item.summary)}>{item.summary}</span>
          )}
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {updated && <span className={cx(pillClass, 'bg-primary text-on-primary')}>Updated since you looked</span>}
            {temporaryEnds !== undefined && (
              <span className={cx(pillClass, 'bg-danger-tint text-danger')}>
                <Icon name="hourglass" className="size-3.5" />
                {temporaryEnds ? `Temporary freeze ends ${cityTime(temporaryEnds)}` : 'Temporary freeze'}
              </span>
            )}
            <FlagPills flags={item.flags} />
            <span className="text-sm text-ink-muted">{item.banks.join(' · ')}</span>
          </span>
        </span>
        <span className={cx('font-mono tabular-nums md:text-end', item.amountAtStake == null && 'text-ink-muted')}>
          {item.amountAtStake == null ? <><span aria-hidden="true">—</span><span className="sr-only">No amount yet</span></> : formatTaka(item.amountAtStake)}
        </span>
        <span className="md:justify-self-end"><OutcomePill item={item} /></span>
      </Link>
    </li>
  )
}
