import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import DataTable from '../../components/DataTable.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import { formatCount } from '../../features/admin/format.js'
import { isMigrationPending, MIGRATION_BODY, MIGRATION_TITLE, reasonLabels } from '../../features/corrections/labels.js'
import TargetProgress from '../../features/corrections/TargetProgress.jsx'
import { reviewFlow } from '../../features/diagrams/adminDiagrams.js'
import { useAsync } from '../../hooks/useAsync.js'
import { adminReviewSummary } from '../../lib/api.js'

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

function Panel({ data }) {
  const { totals, banks, targets } = data
  const facts = [
    ['AI decisions', totals.decisions], ['Correct', totals.correct], ['Wrong', totals.wrong], ['Not reviewed', totals.notReviewed],
    ['Corrections applied', totals.appliedCount], ['Stale corrections', totals.staleCount],
  ]
  const reasons = byReason(totals)
  return (
    <>
      <section aria-label="Totals" className="mt-6 rounded-card border border-rule bg-surface p-5 shadow-card">
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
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
      <DataTable className="mt-3" label="Reviews by bank" columns={bankColumns} rows={banks} rowKey={(b) => b.bankId} />
    </>
  )
}

export default function AdminReviews() {
  const { data, error, loading, reload } = useAsync(adminReviewSummary)
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="me-auto">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-3xl font-semibold tracking-tight">Decision reviews</h1>
            <DiagramInfo diagram={reviewFlow} />
          </div>
          <p className="mt-2 text-ink-muted">All runs. Not reviewed is never counted as correct.</p>
        </div>
        {data && <Button variant="secondary" loading={loading} loadingText="Refreshing…" onClick={reload}><Icon name="refresh" />Refresh</Button>}
      </div>
      {!data && isMigrationPending(error) && <EmptyState className="mt-6" icon="clock" title={MIGRATION_TITLE} body={MIGRATION_BODY} />}
      {!data && error && !isMigrationPending(error) && <ErrorState className="mt-6" title="Couldn't load the review counts" body={error.message} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last figures.</Alert>}
      {data && (data.totals.decisions === 0
        ? <EmptyState className="mt-6" icon="inbox" title="No decisions yet" body="Counts appear once the AI has made a decision on a case." />
        : <Panel data={data} />)}
    </>
  )
}
