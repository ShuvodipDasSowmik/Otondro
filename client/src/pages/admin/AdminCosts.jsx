import { useCallback, useState } from 'react'
import Alert from '../../components/Alert.jsx'
import DataTable from '../../components/DataTable.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import Tabs from '../../components/Tabs.jsx'
import { formatCount, formatUsd, stageName } from '../../features/admin/format.js'
import { caseRef } from '../../features/cases/format.js'
import { costFlow } from '../../features/diagrams/adminDiagrams.js'
import { usePolling } from '../../hooks/usePolling.js'
import { adminCosts } from '../../lib/api.js'

const scopes = [
  { id: 'latest', label: 'Latest run' },
  { id: 'all', label: 'All runs' },
]

const money = (row) => <span className="font-mono">{formatUsd(row.usd)}</span>

const modelColumns = [
  { key: 'model', header: 'Model', render: (m) => <span className="font-mono break-all">{m.model}</span> },
  { key: 'calls', header: 'Calls', align: 'end', render: (m) => formatCount(m.calls) },
  { key: 'usd', header: 'Cost', align: 'end', render: money },
]

function CaseCosts({ cases }) {
  const [highFirst, setHighFirst] = useState(true)
  const rows = [...cases].sort((a, b) => (highFirst ? b.usd - a.usd : a.usd - b.usd))
  const columns = [
    {
      key: 'case',
      header: 'Case',
      render: (c) => (
        <>
          <span className="font-mono whitespace-nowrap">{caseRef({ id: c.caseId, cityCaseId: c.cityCaseId })}</span>
          <span className="text-xs text-ink-muted"> · {c.runId}</span>
          {c.title && <span className="block text-ink-muted">{c.title}</span>}
        </>
      ),
    },
    { key: 'calls', header: 'Calls', align: 'end', render: (c) => formatCount(c.calls) },
    { key: 'tokens', header: 'Tokens in / out', align: 'end', render: (c) => <span className="font-mono">{formatCount(c.tokensIn)} / {formatCount(c.tokensOut)}</span> },
    {
      key: 'usd',
      align: 'end',
      label: 'Cost',
      sortable: true,
      header: (
        <button type="button" onClick={() => setHighFirst((v) => !v)} className="inline-flex items-center gap-1 rounded-control font-medium hover:text-ink" aria-label={`Cost, sorted ${highFirst ? 'highest' : 'lowest'} first. Change order`}>
          Cost<Icon name="chev-d" className={`size-4 ${highFirst ? '' : 'rotate-180'}`} />
        </button>
      ),
      render: money,
    },
  ]
  return <DataTable className="mt-3" label="Cost per case" resetKey={String(highFirst)} columns={columns} rows={rows} rowKey={(c) => c.caseId} />
}

function Breakdown({ data }) {
  return (
    <>
      <h2 className="mt-8 font-display text-xl font-semibold">Where it went</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {data.byStage.map((s) => (
          <li key={s.stage} className="grid grid-cols-[7rem_minmax(0,1fr)_4.5rem] sm:grid-cols-[11rem_minmax(0,1fr)_4.5rem] items-center gap-3" title={`${formatCount(s.calls)} calls · ${formatCount(s.tokensIn)} tokens in, ${formatCount(s.tokensOut)} out · ${Math.round(s.share * 100)}%`}>
            <span>{stageName(s.stage)}</span>
            <span className="h-3 rounded-pill bg-sunk" aria-hidden="true"><span className="block h-3 rounded-pill bg-primary" style={{ width: `${s.share * 100}%` }} /></span>
            <span className="text-end font-mono tabular-nums">{formatUsd(s.usd)}</span>
          </li>
        ))}
      </ul>
      {data.withoutLlmShare > 0 && (
        <p className="mt-4 text-sm">
          <span className="font-semibold tabular-nums">{Math.round(data.withoutLlmShare * 100)}%</span> of case steps needed no LLM call.
          <span className="text-ink-muted"> Estimated as 1 minus (LLM calls ÷ case steps).</span>
        </p>
      )}
      <h2 className="mt-10 font-display text-xl font-semibold">Per case</h2>
      {data.byCase.length === 0 ? (
        <p className="mt-3 rounded-card border border-dashed border-rule-strong bg-surface px-4 py-6 text-center text-sm text-ink-muted">None of these calls belongs to a case.</p>
      ) : (
        <CaseCosts cases={data.byCase} />
      )}
      <h2 className="mt-10 font-display text-xl font-semibold">By model</h2>
      <DataTable className="mt-3" label="Cost by model" columns={modelColumns} rows={data.byModel} rowKey={(m) => m.model} />
    </>
  )
}

export default function AdminCosts() {
  const [scope, setScope] = useState('latest')
  const load = useCallback(() => adminCosts({ run: scope === 'all' ? 'all' : undefined }), [scope])
  const { data, error, loading, reload } = usePolling(load, 10_000)

  let title = 'LLM cost'
  if (data) {
    const spent = formatUsd(data.totals.run)
    if (scope === 'all') title = `All runs have cost ${spent} in LLM calls so far`
    else if (data.runId) title = `${data.runId} has cost ${spent} in LLM calls so far`
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
        <DiagramInfo diagram={costFlow} />
      </div>
      {data && <p className="mt-2 text-ink-muted">{scope === 'all' ? 'Estimated' : `All runs: ${formatUsd(data.totals.allRuns)} · estimated`} from tokens × model price</p>}
      <div className="mt-4"><Tabs tabs={scopes} value={scope} onChange={setScope} label="Which runs" /></div>
      {!data && error && <ErrorState className="mt-6" title="Couldn't load costs" body={`${error.message} Calls are still being recorded.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last figures; trying again shortly.</Alert>}
      {data && (data.totals.calls === 0 ? (
        <EmptyState
          className="mt-6"
          icon="coins"
          title={data.totals.allRuns > 0 ? 'No LLM calls in this run yet' : 'No LLM calls yet'}
          body="Costs appear as soon as the first message is read."
        />
      ) : (
        <Breakdown data={data} />
      ))}
    </>
  )
}
