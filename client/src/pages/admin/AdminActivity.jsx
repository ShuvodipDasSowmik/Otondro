import { useCallback, useState } from 'react'
import Alert from '../../components/Alert.jsx'
import DataTable from '../../components/DataTable.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import Pager from '../../components/Pager.jsx'
import FailingNow from '../../features/admin/FailingNow.jsx'
import FailureLog from '../../features/admin/FailureLog.jsx'
import { formatCount, localTime, sourceName } from '../../features/admin/format.js'
import { caseRef, cityTime } from '../../features/cases/format.js'
import { eventQueue } from '../../features/diagrams/adminDiagrams.js'
import { humanize, issuerName } from '../../features/documents/format.js'
import { PAGE_SIZE } from '../../hooks/usePaged.js'
import { usePolling } from '../../hooks/usePolling.js'
import { adminActivity, adminRuns } from '../../lib/api.js'

// The endpoint takes a limit but no offset, so ask only up to the page shown (plus one to know there is more).
const MAX_FEED = 200

const load = async (page) => {
  const limit = Math.min((page + 1) * PAGE_SIZE + 1, MAX_FEED)
  const [activity, { active }] = await Promise.all([adminActivity({ limit }), adminRuns()])
  return { ...activity, active }
}

const columns = [
  {
    key: 'time',
    header: 'City',
    render: (s) => <span className="font-mono tabular-nums" title={localTime(s.at)}>{cityTime(s.cityAt) ?? '—'}</span>,
  },
  {
    key: 'case',
    header: 'Case',
    render: (s) => (
      <>
        <span className="font-mono whitespace-nowrap">{caseRef({ id: s.caseId, cityCaseId: s.cityCaseId })}</span>
        {s.banks.length > 0 && <span className="block text-xs text-ink-muted">{s.banks.map(issuerName).join(', ')}</span>}
      </>
    ),
  },
  {
    key: 'title',
    header: 'What happened',
    render: (s) => (
      <>
        <span>{s.title}</span>
        <span className="block text-xs text-ink-muted">{s.actor === 'ai' ? 'AI' : humanize(s.actor)}</span>
      </>
    ),
  },
  { key: 'result', header: 'Result', render: (s) => (s.result ? <span className="line-clamp-2 max-w-[24ch]" title={s.result}>{s.result}</span> : '—') },
]

function header(active) {
  if (!active) return ['Activity', 'No run is active right now.']
  const clock = cityTime(active.cityClock)
  const ends = cityTime(active.endsAt)
  const parts = [
    clock && `City ${clock}${ends ? ` of about ${ends}` : ''}`,
    `${formatCount(active.eventsReceived)} events received, ${formatCount(active.eventsDone)} handled`,
    `queue lag ${active.queueLagSeconds} s`,
  ]
  const state = active.status === 'JOINING' ? 'is joining' : 'is live on'
  return [`Run ${active.runId} ${state} the ${sourceName(active.source)}`, parts.filter(Boolean).join(' · ')]
}

export default function AdminActivity() {
  const [wanted, setPage] = useState(0)
  const fetchPage = useCallback(() => load(wanted), [wanted])
  const { data, error, loading, reload } = usePolling(fetchPage, 5000)
  // Until the next page arrives, keep showing the last one that has rows.
  const count = data?.feed.length ?? 0
  const page = Math.max(0, Math.min(wanted, Math.ceil(count / PAGE_SIZE) - 1))
  const rows = data?.feed.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE) ?? []
  const [title, subtitle] = data ? header(data.active) : ['Activity', 'Newest steps across all banks.']
  const empty = data && data.feed.length === 0 && data.openFailures.length === 0 && data.recentFailures.length === 0

  return (
    <>
      <div className="flex items-center gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
        <DiagramInfo diagram={eventQueue} />
      </div>
      <p className="mt-2 text-ink-muted">{subtitle}</p>
      {!data && error && <ErrorState className="mt-6" title="Couldn't load activity" body={`${error.message} Cases keep running; only this view is affected.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last activity; trying again shortly.</Alert>}
      {data && (empty ? (
        <EmptyState
          className="mt-6"
          icon="activity"
          title={data.active ? 'No case activity yet' : 'No run is active'}
          body={data.active ? 'Steps appear here as soon as the first case is opened.' : 'Activity appears here when Byte City starts a run and the first bank connects.'}
        />
      ) : (
        <>
          <FailingNow failures={data.openFailures} />
          <section className="mt-8">
            <h2 className="font-display text-xl font-semibold">Across all banks{data.runId ? `, ${data.runId}` : ''}</h2>
            {data.feed.length === 0 ? (
              <p className="mt-3 rounded-card border border-dashed border-rule-strong bg-surface px-4 py-6 text-center text-sm text-ink-muted">No case steps in this run yet.</p>
            ) : (
              <>
                <DataTable className="mt-3" label="Activity across all banks" columns={columns} rows={rows} rowKey={(s) => s.id} />
                <Pager
                  label="Activity"
                  from={page * PAGE_SIZE + 1}
                  to={page * PAGE_SIZE + rows.length}
                  onPrevious={page > 0 ? () => setPage(page - 1) : null}
                  onNext={count > (page + 1) * PAGE_SIZE && !loading ? () => setPage(page + 1) : null}
                />
              </>
            )}
          </section>
        </>
      ))}
      {data && !empty && <FailureLog failures={data.recentFailures} runId={data.runId} />}
    </>
  )
}
