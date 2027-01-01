import DataTable from '../../components/DataTable.jsx'
import { formatCount } from '../admin/format.js'
import { reasonLabels } from '../corrections/labels.js'
import TargetProgress from '../corrections/TargetProgress.jsx'

// A copy of the panel in pages/admin/AdminReviews.jsx (not exported there), fed with synthetic counts.
// Two changes so it fits beside the side panel: the table has no minimum width and the totals use three columns.
const count = (key) => (row) => <span className="font-mono">{formatCount(row[key])}</span>
const number = (key, header) => ({ key, header, align: 'end', render: count(key) })
const byReason = (counts) => Object.entries(counts.wrongByReason).sort((a, b) => b[1] - a[1])

const bankColumns = [
  {
    key: 'name',
    header: 'Bank',
    block: true,
    render: (b) => (
      <>
        <span className="font-medium">{b.name}</span>
        {byReason(b).length > 0 && (
          <span className="block text-xs text-ink-muted">{byReason(b).map(([code, n]) => `${reasonLabels[code] ?? code} ${n}`).join(' · ')}</span>
        )}
      </>
    ),
  },
  number('decisions', 'Decisions'),
  number('correct', 'Correct'),
  number('wrong', 'Wrong'),
  number('notReviewed', 'Not reviewed'),
  number('appliedCount', 'Applied'),
  number('staleCount', 'Stale'),
]

export default function ReviewPanel({ totals, banks, targets }) {
  const facts = [
    ['AI decisions', totals.decisions], ['Correct', totals.correct], ['Wrong', totals.wrong], ['Not reviewed', totals.notReviewed],
    ['Corrections applied', totals.appliedCount], ['Stale corrections', totals.staleCount],
  ]
  const reasons = byReason(totals)
  return (
    <>
      <section aria-label="Totals" className="rounded-card border border-rule bg-surface p-5 shadow-card">
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-ink-muted">{label}</dt>
              <dd className="mt-0.5 font-mono text-xl font-medium tabular-nums">{formatCount(value)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 border-t border-rule pt-4"><TargetProgress counts={totals} targets={targets} /></div>
      </section>

      <h2 className="mt-8 font-display text-xl font-semibold">Wrong, by reason</h2>
      {reasons.length === 0 ? (
        <p className="mt-3 rounded-card border border-dashed border-rule-strong bg-surface px-4 py-6 text-center text-sm text-ink-muted">No decision has been marked wrong.</p>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {reasons.map(([code, n]) => (
            <li key={code} className="grid grid-cols-[minmax(0,1fr)_5rem_3rem] items-center gap-3 sm:grid-cols-[16rem_minmax(0,1fr)_3rem]">
              <span>{reasonLabels[code] ?? code}</span>
              <span className="h-3 rounded-pill bg-sunk" aria-hidden="true"><span className="block h-3 rounded-pill bg-primary" style={{ width: `${(n / totals.wrong) * 100}%` }} /></span>
              <span className="text-end font-mono tabular-nums">{formatCount(n)}</span>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mt-8 font-display text-xl font-semibold">By bank</h2>
      <DataTable className="mt-3 [&_table]:sm:min-w-0 [&_td]:sm:px-2 [&_th]:sm:px-2" label="Synthetic reviews by bank" columns={bankColumns} rows={banks} rowKey={(b) => b.bankId} />
    </>
  )
}
