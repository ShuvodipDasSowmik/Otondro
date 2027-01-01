import Alert from '../../components/Alert.jsx'
import Card from '../../components/Card.jsx'
import DataTable from '../../components/DataTable.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import StatusPill from '../../components/StatusPill.jsx'
import FailureLog from '../../features/admin/FailureLog.jsx'
import { formatCount, formatUsd, localTime, sourceName } from '../../features/admin/format.js'
import { cityTime } from '../../features/cases/format.js'
import { failureFlow } from '../../features/diagrams/adminDiagrams.js'
import { usePolling } from '../../hooks/usePolling.js'
import { adminActivity, adminRuns } from '../../lib/api.js'

const load = async () => {
  const [runs, activity] = await Promise.all([adminRuns(), adminActivity({ limit: 1 })])
  return { ...runs, failureRunId: activity.runId, failures: activity.recentFailures }
}

function RunState({ status }) {
  if (status === 'RUNNING') return <StatusPill status="investigating">Running</StatusPill>
  if (status === 'JOINING') return <StatusPill status="pending">Joining</StatusPill>
  return <StatusPill status="none">Ended</StatusPill>
}

const columns = [
  { key: 'run', header: 'Run', render: (r) => <span className="font-mono" title={localTime(r.createdAt)}>{r.runId}</span> },
  { key: 'source', header: 'Source', render: (r) => sourceName(r.source) },
  { key: 'state', header: 'State', render: (r) => <RunState status={r.status} /> },
  {
    key: 'events',
    header: 'Events',
    align: 'end',
    render: (r) => (
      <>
        {formatCount(r.events)}
        <span className="block text-xs text-ink-muted whitespace-nowrap">{formatCount(r.eventsDone)} handled{r.eventsFailed > 0 && <span className="text-danger">, {r.eventsFailed} failed</span>}</span>
      </>
    ),
  },
  {
    key: 'cases',
    header: 'Cases',
    align: 'end',
    render: (r) => (
      <>
        {formatCount(r.cases)}
        {r.openCases > 0 && <span className="block text-xs text-ink-muted">{r.openCases} open</span>}
      </>
    ),
  },
  { key: 'failures', header: 'Failures', align: 'end', render: (r) => formatCount(r.failures) },
  { key: 'cost', header: 'LLM cost', align: 'end', render: (r) => <span className="font-mono">{formatUsd(r.costUsd)}</span> },
]

function ActiveRun({ run }) {
  const facts = [
    ['City clock', cityTime(run.cityClock) ?? 'Not known yet'],
    ['Ends at', cityTime(run.endsAt) ?? 'Not known yet'],
    ['Events received', formatCount(run.eventsReceived)],
    ['Handled', formatCount(run.eventsDone)],
    ['Queued', formatCount(run.eventsQueued)],
    ['Queue lag', `${run.queueLagSeconds} s`],
  ]
  return (
    <Card as="section" className="mt-6" aria-label="Active run">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl font-semibold">Run {run.runId} on the {sourceName(run.source)}</h2>
        <RunState status={run.status} />
        {run.secondsPerMinute && <span className="text-sm text-ink-muted">1 city minute = {run.secondsPerMinute} s</span>}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6 text-sm">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-ink-muted">{label}</dt>
            <dd className="mt-1 font-mono text-lg tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

export default function AdminRuns() {
  const { data, error, loading, reload } = usePolling(load, 5000)

  return (
    <>
      <div className="flex items-center gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Runs and failures</h1>
        <DiagramInfo diagram={failureFlow} />
      </div>
      {!data && error && <ErrorState className="mt-6" title="Couldn't load runs" body={`${error.message} Records are not lost; try again.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last list; trying again shortly.</Alert>}
      {data && (
        <>
          {data.active && <ActiveRun run={data.active} />}
          {data.runs.length === 0 ? (
            <EmptyState className="mt-6" icon="server" title="No runs recorded" body="Each Test Runner or Evaluator run is kept here by its run id, even after restarts." />
          ) : (
            <DataTable className="mt-6" label="Runs" columns={columns} rows={data.runs} rowKey={(r) => `${r.runId} ${r.createdAt}`} />
          )}
          {(data.runs.length > 0 || data.failures.length > 0) && <FailureLog failures={data.failures} runId={data.failureRunId} />}
        </>
      )}
    </>
  )
}
