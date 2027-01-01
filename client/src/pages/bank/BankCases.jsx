import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import { cx } from '../../components/cx.js'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Tabs from '../../components/Tabs.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import CaseRow from '../../features/cases/CaseRow.jsx'
import { CaseListSkeleton } from '../../features/cases/CaseSkeleton.jsx'
import { caseRef } from '../../features/cases/format.js'
import { temporaryByCase } from '../../features/cases/freezes.jsx'
import { caseOrder, saveCaseOrder, seenCases, updatedSinceSeen } from '../../features/cases/seen.js'
import { caseFlow } from '../../features/diagrams/caseDiagrams.js'
import { formatTaka } from '../../features/documents/format.js'
import { PAGE_SIZE } from '../../hooks/usePaged.js'
import { usePolling } from '../../hooks/usePolling.js'
import { bankCases, bankFreezes } from '../../lib/api.js'

// Filtered here rather than by the server, so one request feeds every filter and its count.
const states = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'open', label: 'Open', test: (c) => c.status !== 'closed' },
  { id: 'closed', label: 'Closed', test: (c) => c.status === 'closed' },
]
const flags = [
  { id: 'urgent', label: 'Urgent', icon: 'alert' },
  { id: 'unsure', label: 'Unsure', icon: 'help' },
  { id: 'linked', label: 'Linked', icon: 'link' },
]

// The freeze list only adds end times to the rows, so its failure must not take the cases down.
const load = async () => {
  const [list, freezes] = await Promise.all([bankCases(), bankFreezes().catch(() => null)])
  return { ...list, freezes: freezes?.freezes ?? null }
}

// The server sends newest first. That order is kept unless the officer asks for another.
const sorts = {
  priority: ['Most pressing first', (ends) => (a, b) =>
    (b.id in ends) - (a.id in ends)
    || String(ends[a.id] ?? '').localeCompare(String(ends[b.id] ?? ''))
    || b.flags.includes('urgent') - a.flags.includes('urgent')],
  amount: ['Largest amount first', () => (a, b) => (b.amountAtStake ?? -1) - (a.amountAtStake ?? -1)],
  newest: ['Newest first', () => () => 0],
}

function matches(item, text) {
  const amount = item.amountAtStake
  return [caseRef(item), item.title, item.summary, item.banks.join(' '), amount != null && `${amount} ${formatTaka(amount)}`]
    .filter(Boolean)
    .some((value) => value.toLowerCase().includes(text))
}

const isTyping = (el) => el.closest('input, select, textarea, [role="tablist"]')

export default function BankCases() {
  const { user } = useAuth()
  const { data, error, loading, reload } = usePolling(load, 10_000)
  // Filters live in the address, so Back from a case returns to the same list.
  const [params, setParams] = useSearchParams()
  const set = (key, value, fallback = '') => setParams((p) => {
    if (value === fallback) p.delete(key)
    else p.set(key, value)
    return p
  }, { replace: true })

  const state = states.find((s) => s.id === params.get('status')) ?? states[0]
  const on = flags.filter((f) => params.getAll('flag').includes(f.id)).map((f) => f.id)
  const search = params.get('q') ?? ''
  const sort = sorts[params.get('sort')] ? params.get('sort') : 'priority'
  const text = search.trim().toLowerCase()
  const [seen] = useState(seenCases)
  const searchBox = useRef(null)
  const [opened] = useState(() => caseOrder().opened)
  const [more, setMore] = useState({})
  const visible = ({ title, rows }) => {
    const at = rows.findIndex((c) => c.id === opened)
    return rows.slice(0, Math.max(more[title] ?? PAGE_SIZE, Math.ceil((at + 1) / PAGE_SIZE) * PAGE_SIZE))
  }
  const list = useRef(null)

  const cases = data?.cases ?? []
  const ends = temporaryByCase(data?.freezes ?? [])
  // A temporary freeze needs a person's eye even after the case itself is closed.
  const needsAttention = (c) => c.id in ends || (c.status !== 'closed' && (c.flags.includes('urgent') || c.flags.includes('unsure')))
  const groups = [
    { title: 'Needs attention', hint: 'Urgent, unsure, or holding money only temporarily', test: needsAttention },
    { title: 'Being handled', test: (c) => c.status !== 'closed' && !needsAttention(c) },
    { title: 'Closed', test: (c) => c.status === 'closed' && !needsAttention(c) },
  ]
  const inState = cases.filter(state.test)
  const shown = inState.filter((c) => on.every((f) => c.flags.includes(f))).filter((c) => !text || matches(c, text))
  const sections = groups
    .map((g) => ({ ...g, rows: shown.filter(g.test).sort(sorts[sort][1](ends)) }))
    .filter((g) => g.rows.length > 0)
  const attention = cases.filter(needsAttention).length
  const changed = cases.filter((c) => updatedSinceSeen(c, seen)).length

  const order = sections.flatMap((g) => g.rows.map((c) => c.id)).join(',')
  useEffect(() => {
    if (order) saveCaseOrder({ ids: order.split(','), search: params.toString() })
  }, [order, params])

  // Coming back from a case puts the keyboard where it was.
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current || !data) return
    restored.current = true
    const { opened } = caseOrder()
    if (opened) list.current?.querySelector(`[data-case="${CSS.escape(opened)}"]`)?.focus()
    saveCaseOrder({ opened: null })
  }, [data])

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      if (e.key === '/') {
        e.preventDefault()
        searchBox.current?.focus()
        return
      }
      const step = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[e.key]
      const rows = [...(list.current?.querySelectorAll('[data-case]') ?? [])]
      if (!step || rows.length === 0) return
      const at = rows.indexOf(document.activeElement)
      // Arrows keep scrolling the page until a row is selected.
      if (at < 0 && e.key.startsWith('Arrow')) return
      e.preventDefault()
      rows[at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + step))].focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const tabs = states.map((s) => ({
    id: s.id,
    label: <>{s.label} <span className="tabular-nums text-ink-muted">{cases.filter(s.test).length}</span></>,
  }))
  const toggle = (id) => setParams((p) => {
    p.delete('flag')
    for (const f of on.includes(id) ? on.filter((x) => x !== id) : [...on, id]) p.append('flag', f)
    return p
  }, { replace: true })

  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-balance">Cases involving {user.bank?.name}</h1>
            <DiagramInfo diagram={caseFlow} />
          </div>
          {data && (
            <p className="mt-1 text-ink-muted" role="status">
              {data.runId
                ? <>Run {data.runId} · <span className={cx(attention > 0 && 'font-medium text-ink')}>{attention} {attention === 1 ? 'needs' : 'need'} attention</span>{changed > 0 && ` · ${changed} updated since you looked`}</>
                : 'No run yet'}
            </p>
          )}
        </div>
        <label className="relative ms-auto w-full sm:w-72">
          <span className="sr-only">Search cases</span>
          <Icon name="search" className="size-4 absolute start-3 top-3 text-ink-muted" />
          <input
            ref={searchBox}
            type="search"
            value={search}
            onChange={(e) => set('q', e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && e.target.blur()}
            placeholder="Case, title, bank or amount"
            className="h-10 w-full rounded-control border border-rule-strong bg-surface ps-9 pe-3 text-base sm:text-sm"
          />
        </label>
      </div>

      {!data && error && <ErrorState className="mt-5" title="Couldn't load cases" body={`${error.message} Cases keep being handled; only this list failed.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <CaseListSkeleton />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last list; trying again shortly.</Alert>}
      {data && data.freezes === null && <Alert tone="warning" className="mt-4">Freeze end times couldn't load. Check the Freezes page for temporary freezes.</Alert>}
      {data && (cases.length === 0 ? (
        <EmptyState className="mt-5" title={`No cases involve ${user.bank?.name} yet`} body={`A case appears here the moment money moves through a ${user.bank?.name} account or one of its customers writes in.`} />
      ) : (
        <>
          <div className="mt-5"><Tabs id="cases" label="Filter by status" tabs={tabs} value={state.id} onChange={(id) => set('status', id, 'all')} /></div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Show only" className="flex flex-wrap gap-2">
              {flags.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={on.includes(f.id)}
                  onClick={() => toggle(f.id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-rule-strong bg-surface px-3 text-sm hover:bg-sunk aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-on-ink"
                >
                  <Icon name={f.icon} className="size-3.5" />{f.label}
                  <span className="tabular-nums">{inState.filter((c) => c.flags.includes(f.id)).length}</span>
                </button>
              ))}
            </div>
            <label className="ms-auto inline-flex items-center gap-2 text-sm text-ink-muted">
              Sort
              <select value={sort} onChange={(e) => set('sort', e.target.value, 'priority')} className="h-8 rounded-control border border-rule-strong bg-surface px-2 text-ink">
                {Object.entries(sorts).map(([id, [label]]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          </div>
          <div ref={list} role="tabpanel" id={`cases-panel-${state.id}`} aria-labelledby={`cases-tab-${state.id}`} className="mt-4">
            {sections.length === 0 ? (
              <>
                <EmptyState icon="filter" title={text ? 'No cases match your search' : 'No cases match these filters'} body="New cases still appear here as they arrive." />
                <p className="mt-3 text-center"><Button variant="secondary" size="sm" onClick={() => setParams({}, { replace: true })}>Clear filters</Button></p>
              </>
            ) : (
              <div className="space-y-6">
                {sections.map((group) => (
                  <section key={group.title}>
                    <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                      {group.title}<span className="font-normal tabular-nums text-ink-muted">{group.rows.length}</span>
                      {group.hint && <span className="font-normal text-ink-muted max-sm:hidden">· {group.hint}</span>}
                    </h2>
                    <ul className="divide-y divide-rule overflow-hidden rounded-card border border-rule bg-surface shadow-card">
                      {visible(group).map((c) => (
                        <CaseRow key={c.id} item={c} temporaryEnds={ends[c.id]} updated={updatedSinceSeen(c, seen)} onOpen={(id) => saveCaseOrder({ opened: id })} />
                      ))}
                    </ul>
                    {group.rows.length > visible(group).length && (
                      <p className="mt-2 text-center">
                        <Button variant="secondary" size="sm" onClick={() => setMore((m) => ({ ...m, [group.title]: visible(group).length + PAGE_SIZE }))}>
                          Show {Math.min(PAGE_SIZE, group.rows.length - visible(group).length)} more of {group.rows.length - visible(group).length}
                        </Button>
                      </p>
                    )}
                  </section>
                ))}
              </div>
            )}
          </div>
          <p className="mt-4 text-xs text-ink-muted max-lg:hidden">
            Keys: <kbd className="font-mono">j</kbd> / <kbd className="font-mono">k</kbd> move between cases, <kbd className="font-mono">Enter</kbd> opens, <kbd className="font-mono">/</kbd> searches.
          </p>
        </>
      ))}
    </>
  )
}
