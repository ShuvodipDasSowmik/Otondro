import { Link } from 'react-router-dom'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import Icon from '../../components/Icon.jsx'
import { linkedCases } from '../diagrams/caseDiagrams.js'
import { formatTaka } from '../documents/format.js'
import { OutcomePill } from './CaseParts.jsx'

function LinkedCase({ item }) {
  if (!item.caseId) {
    return (
      <p className="flex items-start gap-1.5 py-2 text-ink-muted">
        <Icon name="eye-off" className="size-4 mt-0.5 shrink-0" />A case at other banks. Its details are hidden from you.
      </p>
    )
  }
  return (
    <Link to={`/bank/cases/${encodeURIComponent(item.caseId)}`} className="group block py-2">
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="font-medium text-primary underline group-hover:no-underline">{item.cityCaseId ?? 'Open case'}</span>
        <OutcomePill item={item} />
      </span>
      <span className="text-ink-muted">{item.title ?? formatTaka(item.amountAtStake)}</span>
    </Link>
  )
}

/** One card per account that several cases lead to. */
export default function LinkedCases({ links, className }) {
  const accounts = Map.groupBy(links, (l) => l.accountId)
  return [...accounts].map(([account, cases]) => (
    <section key={account} className={className}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium flex items-center gap-2"><Icon name="link" />Same account in {cases.length + 1} cases</h2>
        <DiagramInfo diagram={linkedCases} />
      </div>
      <p className="mt-1 text-ink-muted">Stolen money reached <span className="font-mono text-ink">{account}</span>.</p>
      <ul className="mt-2 divide-y divide-rule border-t border-rule">
        {cases.map((item, i) => <li key={item.caseId ?? i} className="last:-mb-2"><LinkedCase item={item} /></li>)}
      </ul>
    </section>
  ))
}
