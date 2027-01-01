import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import Tabs from '../../components/Tabs.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import { DecisionStamp, UncertaintyNote } from '../../features/cases/CaseParts.jsx'
import { bnProps, caseRef, cityTime } from '../../features/cases/format.js'
import LinkedCases from '../../features/cases/LinkedCases.jsx'
import Messages, { Report } from '../../features/cases/Messages.jsx'
import MoneyMap from '../../features/cases/MoneyMap.jsx'
import Timeline from '../../features/cases/Timeline.jsx'
import ReviewControl from '../../features/corrections/ReviewControl.jsx'
import { formatTaka } from '../../features/documents/format.js'
import { usePolling } from '../../hooks/usePolling.js'
import { bankCase } from '../../lib/api.js'

const tabs = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'map', label: 'Money map' },
  { id: 'messages', label: 'Messages and files' },
  { id: 'report', label: 'Outcome and report' },
]

const isOpen = (data) => data.case.status !== 'closed'

const asideCard = 'rounded-card border border-rule bg-surface p-4 text-sm break-words'

/** The four things an officer checks first, in one line of the docket. */
function Facts({ item, freezes }) {
  const held = freezes.filter((f) => f.status === 'ACTIVE').reduce((sum, f) => sum + f.amount, 0)
  const facts = [
    ['At stake', item.amountAtStake != null && formatTaka(item.amountAtStake), 'font-mono'],
    ['Frozen now', freezes.length > 0 && formatTaka(held), 'font-mono text-freeze'],
    ['Banks', item.banks.join(', ')],
    ['LLM cost', `$${Number(item.costUsd ?? 0).toFixed(4)}`, 'font-mono'],
  ].filter(([, value]) => value)
  return (
    <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-y border-rule py-3 text-sm">
      {facts.map(([label, value, tone]) => (
        <div key={label}>
          <dt className="text-xs text-ink-muted">{label}</dt>
          <dd className={`mt-0.5 flex min-h-7 items-center font-medium tabular-nums ${tone ?? ''}`}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Case({ caseId }) {
  const { user } = useAuth()
  const load = useCallback(() => bankCase(caseId), [caseId])
  const { data, error, loading, reload } = usePolling(load, 5_000, isOpen)
  const [tab, setTab] = useState('timeline')

  if (error?.status === 404) {
    return <EmptyState className="mt-4" icon="file" title="Case not found" body={`It doesn't exist, or it doesn't involve ${user.bank?.name}.`} />
  }
  if (!data && error) {
    return <ErrorState className="mt-4" title="Couldn't load this case" body={`${error.message} Try again; nothing is lost.`} onRetry={reload} retrying={loading} />
  }
  if (!data) return <Skeleton className="mt-4" />

  const { case: item, steps, messages, freezes, trail, links, visibility } = data
  const opened = cityTime(item.openedCityAt)
  const title = item.title || item.summary || 'New case'
  const expiries = freezes.filter((f) => f.status === 'ACTIVE' && f.kind === 'TEMPORARY' && f.expiresCityAt)
  const ends = expiries.map((f) => f.expiresCityAt).sort()[0]

  return (
    <>
      {error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last data; trying again shortly.</Alert>}
      <header className="mt-4 flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1 basis-72 break-words">
          <p className="font-mono text-sm text-ink-muted">
            {[caseRef(item), `run ${item.runId}`, opened && `opened city ${opened}`].filter(Boolean).join(' · ')}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-balance" {...bnProps(title)}>{title}</h1>
          {ends && (
            <p className="mt-2">
              <span className="inline-flex items-center gap-1 h-6 px-2 rounded-pill text-xs font-medium bg-danger-tint text-danger">
                <Icon name="clock" className="size-3.5" />Temporary freeze ends city {cityTime(ends)}
              </span>
            </p>
          )}
        </div>
        <DecisionStamp item={item} />
      </header>
      <Facts item={item} freezes={freezes} />
      {/* On a phone the side column falls below the whole timeline, so doubt is said up here. */}
      {item.unsureAbout.length > 0 && <div className="mt-4 lg:hidden"><UncertaintyNote items={item.unsureAbout} /></div>}

      <div className={`mt-6 grid gap-8 ${tab === 'map' ? '' : 'lg:grid-cols-[minmax(0,1fr)_20rem]'}`}>
        <div className="min-w-0">
          <Tabs label="Case sections" tabs={tabs} value={tab} onChange={setTab} />
          <div role="tabpanel" aria-label={tabs.find((t) => t.id === tab).label} className="mt-4">
            {tab === 'timeline' && (steps.length === 0
              ? <EmptyState icon="clock" title="This case has no steps yet" body="The message arrived and is queued. Steps appear within seconds." />
              : <Timeline steps={steps} open={isOpen(data)} reviewSlot={(step) => <ReviewControl caseId={caseId} step={step} onSaved={reload} />} />)}
            {tab === 'map' && <MoneyMap trail={trail} freezes={freezes} bankId={user.bank?.id} />}
            {tab === 'messages' && <Messages messages={messages} />}
            {tab === 'report' && <Report item={item} bankName={user.bank?.name} />}
          </div>
        </div>
        <aside className={tab === 'map' ? 'grid min-w-0 items-start gap-4 md:grid-cols-3' : 'space-y-4 min-w-0'}>
          {item.unsureAbout.length > 0 && <div className="max-lg:hidden"><UncertaintyNote items={item.unsureAbout} /></div>}
          {visibility.hiddenFields.length > 0 && (
            <section className={asideCard}>
              <h2 className="font-medium flex items-center gap-2"><Icon name="eye-off" />What {user.bank?.name} can see</h2>
              <p className="mt-1 text-ink-muted">{visibility.reason}</p>
            </section>
          )}
          <LinkedCases links={links} className={asideCard} />
        </aside>
      </div>
    </>
  )
}

export default function CaseDetail() {
  const { caseId } = useParams()
  return (
    <>
      <Link to="/bank/cases" className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <Icon name="arrow-l" />All cases
      </Link>
      {/* Keyed so a linked case starts fresh instead of showing the previous one. */}
      <Case key={caseId} caseId={caseId} />
    </>
  )
}
