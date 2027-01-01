import { Link } from 'react-router-dom'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { formatTaka } from '../documents/format.js'
import { OutcomePill, pillClass } from './CaseParts.jsx'
import { bnProps, caseRef, cityTime } from './format.js'

const flags = {
  urgent: ['bg-danger-tint text-danger', 'clock', 'Urgent'],
  unsure: ['bg-warning-tint text-warning', 'help', 'Unsure'],
  linked: ['bg-sunk text-ink', 'link', 'Linked'],
}

export default function CaseRow({ item }) {
  const title = item.title || item.summary || 'New case'
  const opened = cityTime(item.openedCityAt)
  return (
    <li>
      <Link to={`/bank/cases/${encodeURIComponent(item.id)}`} className="grid gap-2 px-4 py-4 transition-colors hover:bg-sunk/60 focus-visible:-outline-offset-2 md:grid-cols-[7rem_minmax(0,1fr)_8rem_10rem] md:items-center">
        <span className="font-mono text-sm">
          {caseRef(item)}
          {opened && <span className="text-ink-muted tabular-nums max-md:ms-2 md:block">{opened}</span>}
        </span>
        <span className="min-w-0 break-words">
          <span className="block font-medium" {...bnProps(title)}>{title}</span>
          {item.title && item.summary && item.summary !== item.title && (
            <span className="mt-0.5 block max-w-[68ch] text-sm text-ink-muted line-clamp-2" {...bnProps(item.summary)}>{item.summary}</span>
          )}
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            {item.flags.filter((f) => flags[f]).map((f) => {
              const [tone, icon, label] = flags[f]
              return <span key={f} className={cx(pillClass, tone)}><Icon name={icon} className="size-3.5" />{label}</span>
            })}
            <span className="text-sm text-ink-muted">{item.banks.join(' · ')}</span>
          </span>
        </span>
        <span className={cx('font-mono tabular-nums md:text-end', item.amountAtStake == null && 'text-ink-muted')}>
          {item.amountAtStake == null ? '—' : formatTaka(item.amountAtStake)}
        </span>
        <span className="md:justify-self-end"><OutcomePill item={item} /></span>
      </Link>
    </li>
  )
}
