import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Tabs from '../../components/Tabs.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import CaseBrief from '../../features/cases/CaseBrief.jsx'
import { DecisionStamp, FlagPills } from '../../features/cases/CaseParts.jsx'
import { CaseDetailSkeleton } from '../../features/cases/CaseSkeleton.jsx'
import { bnProps, caseRef, cityTime } from '../../features/cases/format.js'
import LinkedCases from '../../features/cases/LinkedCases.jsx'
import Messages, { Report } from '../../features/cases/Messages.jsx'
import MoneyMap from '../../features/cases/MoneyMap.jsx'
import { caseOrder, markSeen, saveCaseOrder } from '../../features/cases/seen.js'
import { isKey } from '../../features/cases/steps.js'
import Timeline from '../../features/cases/Timeline.jsx'
import { decisionFlow, messageFlow, moneyTrace, privacy } from '../../features/diagrams/caseDiagrams.js'
import ReviewControl from '../../features/corrections/ReviewControl.jsx'
import { usePolling } from '../../hooks/usePolling.js'
import { bankCase } from '../../lib/api.js'

const tabIds = ['timeline', 'map', 'messages', 'report']
const isOpen = (data) => data.case.status !== 'closed'
const asideCard = 'rounded-card border border-rule bg-surface p-4 text-sm break-words'
const diagrams = { timeline: decisionFlow, map: moneyTrace, messages: messageFlow }

// The router shows another tab a little after the click, so the jump waits for the render that holds its target.
function useReveal() {
  const pending = useRef(null)
  useEffect(() => {
    const el = pending.current && document.getElementById(pending.current)
    if (!el || el.closest('[hidden]')) return
    pending.current = null
    el.closest('details')?.setAttribute('open', '')
    el.scrollIntoView({ block: 'start' })
    el.focus({ preventScroll: true })
  })
  return (id) => { pending.current = id }
}

/** Steps that arrived while the officer was reading. Nothing on screen moves for them. */
function useNewSteps(steps) {
  const known = useRef(null)
  const [fresh, setFresh] = useState(() => new Set())
  useEffect(() => {
    if (!steps) return
    const added = known.current ? steps.filter((s) => !known.current.has(s.id)).map((s) => s.id) : []
    known.current = new Set(steps.map((s) => s.id))
    if (added.length) setFresh((old) => new Set([...old, ...added]))
  }, [steps])
  // The bar is dismissed once read; the steps keep their mark while the case is open.
  const [read, setRead] = useState(() => new Set())
  const unread = [...fresh].filter((id) => !read.has(id))
  return [fresh, unread, () => setRead(new Set(fresh))]
}

function Case({ caseId }) {
  const { user } = useAuth()
  const load = useCallback(() => bankCase(caseId), [caseId])
  const { data, error, loading, reload } = usePolling(load, 5_000, isOpen)
  const [params, setParams] = useSearchParams()
  const tab = tabIds.includes(params.get('tab')) ? params.get('tab') : 'timeline'
  const keyOnly = params.get('steps') === 'key'
  const set = (changes) => setParams((p) => {
    for (const [key, value] of Object.entries(changes)) value ? p.set(key, value) : p.delete(key)
    return p
  }, { replace: true })
  // A tab stays mounted once visited, so a half-written review or an open table survives a look elsewhere.
  const [visited, setVisited] = useState(() => new Set([tab]))
  if (!visited.has(tab)) setVisited(new Set([...visited, tab]))

  const [fresh, unread, markRead] = useNewSteps(data?.steps)
  const item = data?.case
  useEffect(() => { if (item) markSeen(item) }, [item])

  const reveal = useReveal()
  const heading = useRef(null)
  const ready = Boolean(data)
  useEffect(() => { if (ready) heading.current?.focus({ preventScroll: true }) }, [ready])

  if (error?.status === 404) {
    return <EmptyState className="mt-4" icon="file" title="Case not found" body={`It doesn't exist, or it doesn't involve ${user.bank?.name}.`} />
  }
  if (!data && error) {
    return <ErrorState className="mt-4" title="Couldn't load this case" body={`${error.message} Try again; nothing is lost.`} onRetry={reload} retrying={loading} />
  }
  if (!data) return <CaseDetailSkeleton />

  const { steps, messages, freezes, trail, links, visibility } = data
  const opened = cityTime(item.openedCityAt)
  const last = cityTime(steps.at(-1)?.cityAt)
  const title = item.title || item.summary || 'New case'

  const jump = (stepId) => {
    const step = steps.find((s) => s.id === stepId)
    reveal(`step-${stepId}`)
    set({ tab: '', steps: keyOnly && step && isKey(step) ? 'key' : '' })
  }
  // Evidence that is on this case opens where it lives.
  const openEvidence = (id) => {
    if (messages.some((m) => m.cityMessageId === id)) return () => { reveal(`msg-${id}`); set({ tab: 'messages' }) }
    if (trail?.hops?.some((h) => h.ref === id)) return () => { reveal('case-panel-map'); set({ tab: 'map' }) }
    return null
  }

  const counts = { messages: messages.length }
  const tabs = [['timeline', 'Timeline'], ['map', 'Money map'], ['messages', 'Messages and files'], ['report', 'Outcome and report']]
    .map(([id, label]) => ({
      id,
      label: counts[id] ? <>{label} <span className="tabular-nums text-ink-muted">{counts[id]}</span></> : label,
    }))
  const panels = {
    timeline: () => (steps.length === 0
      ? <EmptyState icon="clock" title="This case has no steps yet" body="The message arrived and is queued. Steps appear within seconds." />
      : <Timeline
          steps={steps}
          opened={item.openedCityAt}
          open={isOpen(data)}
          keyOnly={keyOnly}
          onKeyOnly={(value) => set({ steps: value ? 'key' : '' })}
          fresh={fresh}
          onOpen={openEvidence}
          reviewSlot={(step) => <ReviewControl caseId={caseId} step={step} onSaved={reload} />}
        />),
    map: () => <MoneyMap trail={trail} freezes={freezes} bankId={user.bank?.id} />,
    messages: () => <Messages messages={messages} />,
    report: () => <Report item={item} bankName={user.bank?.name} />,
  }
  const side = visibility.hiddenFields.length > 0 || links.length > 0

  return (
    <>
      {error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last data; trying again shortly.</Alert>}
      <header className="mt-4 flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1 basis-72 break-words">
          <p className="font-mono text-sm text-ink-muted">
            {[caseRef(item), `run ${item.runId}`, opened && `opened city ${opened}`, last && `last step ${last}`].filter(Boolean).join(' · ')}
          </p>
          <h1 ref={heading} tabIndex={-1} className="mt-1 font-display text-3xl font-semibold tracking-tight text-balance focus:outline-none" {...bnProps(title)}>{title}</h1>
          {item.flags.length > 0 && <p className="mt-2 flex flex-wrap gap-1.5"><FlagPills flags={item.flags} /></p>}
        </div>
        <DecisionStamp item={item} />
      </header>
      <CaseBrief item={item} steps={steps} freezes={freezes} bank={user.bank} onJump={jump} />

      <div className={`mt-6 grid gap-8 ${tab !== 'map' && side ? 'lg:grid-cols-[minmax(0,1fr)_18rem]' : ''}`}>
        <div className="min-w-0">
          <div className="sticky top-0 z-20 bg-paper max-lg:static">
            <Tabs id="case" label="Case sections" tabs={tabs} value={tab} onChange={(id) => set({ tab: id === 'timeline' ? '' : id })} />
          </div>
          {tabIds.filter((id) => visited.has(id)).map((id) => (
            <div key={id} role="tabpanel" id={`case-panel-${id}`} aria-labelledby={`case-tab-${id}`} tabIndex={-1} hidden={id !== tab} className="mt-4 scroll-mt-16">
              {diagrams[id] && <div className="mb-1 flex justify-end"><DiagramInfo diagram={diagrams[id]} /></div>}
              {panels[id]()}
            </div>
          ))}
        </div>
        {side && (
          <aside className={tab === 'map' ? 'grid min-w-0 items-start gap-4 md:grid-cols-2' : 'space-y-4 min-w-0'}>
            <LinkedCases links={links} className={asideCard} />
            {visibility.hiddenFields.length > 0 && (
              <section className={asideCard}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-medium flex items-center gap-2"><Icon name="eye-off" />What {user.bank?.name} can see</h2>
                  <DiagramInfo diagram={privacy} />
                </div>
                <p className="mt-1 text-ink-muted">{visibility.reason}</p>
              </section>
            )}
          </aside>
        )}
      </div>

      <div role="status" className="fixed inset-x-4 bottom-4 z-30 flex justify-center pointer-events-none">
        {unread.length > 0 && (
          <span className="pointer-events-auto inline-flex items-center gap-1 rounded-card bg-ink py-1.5 ps-4 pe-1.5 text-sm text-on-ink shadow-pop">
            {unread.length} new {unread.length === 1 ? 'step' : 'steps'}
            <Button variant="secondary" size="sm" className="ms-2" onClick={() => { jump(unread[0]); markRead() }}>Show</Button>
            <button type="button" aria-label="Dismiss" onClick={markRead} className="size-8 inline-flex items-center justify-center rounded-control"><Icon name="x" /></button>
          </span>
        )}
      </div>
    </>
  )
}

/** Back to the list as it was left, and on to its neighbours without going back at all. */
function CaseNav({ caseId }) {
  const navigate = useNavigate()
  const { ids, search } = caseOrder()
  const at = ids.indexOf(caseId)
  const previous = at > 0 ? ids[at - 1] : null
  const next = at >= 0 ? ids[at + 1] : null
  const go = useCallback((id) => {
    saveCaseOrder({ opened: id })
    navigate(`/bank/cases/${encodeURIComponent(id)}`)
  }, [navigate])

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea, dialog')) return
      const target = { '[': previous, ']': next }[e.key]
      if (target) go(target)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [previous, next, go])

  return (
    <nav aria-label="Case navigation" className="flex flex-wrap items-center gap-2 text-sm">
      <Link to={{ pathname: '/bank/cases', search }} className="inline-flex items-center gap-1.5 rounded-control text-ink-muted hover:text-ink">
        <Icon name="arrow-l" />All cases
      </Link>
      {at >= 0 && ids.length > 1 && (
        <span className="ms-auto inline-flex items-center gap-2">
          <span className="tabular-nums text-ink-muted">{at + 1} of {ids.length}</span>
          <Button variant="secondary" size="sm" disabled={!previous} onClick={() => go(previous)} title="Previous case  [">
            <Icon name="arrow-l" />Previous<span className="sr-only"> case</span>
          </Button>
          <Button variant="secondary" size="sm" disabled={!next} onClick={() => go(next)} title="Next case  ]">
            Next<span className="sr-only"> case</span><Icon name="arrow-r" />
          </Button>
        </span>
      )}
    </nav>
  )
}

export default function CaseDetail() {
  const { caseId } = useParams()
  return (
    <>
      <CaseNav caseId={caseId} />
      {/* Keyed so a linked case starts fresh instead of showing the previous one. */}
      <Case key={caseId} caseId={caseId} />
    </>
  )
}
