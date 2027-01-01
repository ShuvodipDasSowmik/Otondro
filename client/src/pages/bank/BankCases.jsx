import { useState } from 'react'
import Alert from '../../components/Alert.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import Tabs from '../../components/Tabs.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import CaseRow from '../../features/cases/CaseRow.jsx'
import { caseRef } from '../../features/cases/format.js'
import { formatTaka } from '../../features/documents/format.js'
import { usePolling } from '../../hooks/usePolling.js'
import { bankCases } from '../../lib/api.js'

// Filtered here rather than by the server, so one request feeds every tab and its count.
const filters = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'urgent', label: 'Urgent', test: (c) => c.flags.includes('urgent') },
  { id: 'unsure', label: 'Unsure', test: (c) => c.flags.includes('unsure') },
  { id: 'linked', label: 'Linked', test: (c) => c.flags.includes('linked') },
  { id: 'open', label: 'Open', test: (c) => c.status !== 'closed' },
  { id: 'closed', label: 'Closed', test: (c) => c.status === 'closed' },
]

const load = () => bankCases()

// What to read first. The server sends newest first, and that order is kept inside each group.
const needsAttention = (c) => c.status !== 'closed' && (c.flags.includes('urgent') || c.flags.includes('unsure'))
const groups = [
  { title: 'Needs attention', test: needsAttention },
  { title: 'Being handled', test: (c) => c.status !== 'closed' && !needsAttention(c) },
  { title: 'Closed', test: (c) => c.status === 'closed' },
]
const urgentFirst = (a, b) => b.flags.includes('urgent') - a.flags.includes('urgent')

function matches(item, text) {
  const amount = item.amountAtStake
  return [caseRef(item), item.title, item.summary, amount != null && `${amount} ${formatTaka(amount)}`]
    .filter(Boolean)
    .some((value) => value.toLowerCase().includes(text))
}

export default function BankCases() {
  const { user } = useAuth()
  const { data, error, loading, reload } = usePolling(load, 10_000)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')

  const cases = data?.cases ?? []
  const text = search.trim().toLowerCase()
  const shown = cases.filter(filters.find((f) => f.id === filter).test).filter((c) => !text || matches(c, text))
  const attention = cases.filter(needsAttention).length
  const tabs = filters.map((f) => ({
    id: f.id,
    label: <>{f.label} <span className="tabular-nums text-ink-muted">{cases.filter(f.test).length}</span></>,
  }))

  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Cases involving {user.bank?.name}</h1>
          {data && (
            <p className="mt-1 text-ink-muted">
              {data.runId ? `Run ${data.runId} · ${attention} ${attention === 1 ? 'needs' : 'need'} attention` : 'No run yet'}
            </p>
          )}
        </div>
        <label className="relative ms-auto w-full sm:w-72">
          <span className="sr-only">Search cases</span>
          <Icon name="search" className="size-4 absolute start-3 top-3 text-ink-muted" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Case, title or amount" className="h-10 w-full rounded-control border border-rule-strong bg-surface ps-9 pe-3 text-base sm:text-sm" />
        </label>
      </div>

      {!data && error && <ErrorState className="mt-5" title="Couldn't load cases" body={`${error.message} Cases keep being handled; only this list failed.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-5" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last list; trying again shortly.</Alert>}
      {data && (cases.length === 0 ? (
        <EmptyState className="mt-5" title={`No cases involve ${user.bank?.name} yet`} body={`A case appears here the moment money moves through a ${user.bank?.name} account or one of its customers writes in.`} />
      ) : (
        <>
          <div className="mt-5"><Tabs label="Filter cases" tabs={tabs} value={filter} onChange={setFilter} /></div>
          <div role="tabpanel" aria-label={filters.find((f) => f.id === filter).label} className="mt-4">
            {shown.length === 0 ? (
              <EmptyState icon="filter" title={text ? 'No cases match your search' : 'No cases in this tab'} />
            ) : (
              <div className="space-y-6">
                {groups.map((group) => {
                  const rows = shown.filter(group.test).sort(urgentFirst)
                  if (rows.length === 0) return null
                  return (
                    <section key={group.title}>
                      <h2 className="mb-2 flex items-baseline gap-2 text-sm font-semibold">{group.title}<span className="font-normal tabular-nums text-ink-muted">{rows.length}</span></h2>
                      <ul className="divide-y divide-rule overflow-hidden rounded-card border border-rule bg-surface shadow-card">
                        {rows.map((c) => <CaseRow key={c.id} item={c} />)}
                      </ul>
                    </section>
                  )
                })}
              </div>
            )}
          </div>
        </>
      ))}
    </>
  )
}
