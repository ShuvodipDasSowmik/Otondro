import { Link } from 'react-router-dom'
import Icon from '../../components/Icon.jsx'
import { formatTaka, issuerName } from '../documents/format.js'
import { SourceCitation } from './CaseParts.jsx'
import { bnProps, cityTime } from './format.js'
import { byUrgency, FreezeState, heldTotal } from './freezes.jsx'
import { isBlocked, isDecision, readable } from './steps.js'

const jumpClass = 'rounded-control text-start font-medium text-primary underline hover:no-underline'

function Row({ label, children }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
      <h2 className="text-ink-muted">{label}</h2>
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

function Money({ item, freezes, bank }) {
  const mine = freezes.filter((f) => f.bankId === bank.id)
  const others = freezes.length - mine.length
  const held = heldTotal(freezes)
  return (
    <>
      <p className="flex flex-wrap gap-x-5 gap-y-1">
        {item.amountAtStake == null
          ? <span className="text-ink-muted">Amount at stake not known yet</span>
          : <span><span className="font-mono font-medium tabular-nums">{formatTaka(item.amountAtStake)}</span> <span className="text-ink-muted">at stake</span></span>}
        {freezes.length > 0 ? (
          <span><span className="font-mono font-medium tabular-nums text-freeze">{formatTaka(held)}</span> <span className="text-ink-muted">held now{others > 0 && held > 0 && `, ${formatTaka(heldTotal(mine))} of it at ${bank.name}`}</span></span>
        ) : (
          <span className="font-medium">Nothing is frozen</span>
        )}
      </p>
      {freezes.length > 0 && (
        <ul className="mt-2 divide-y divide-rule border-t border-rule">
          {[...freezes].sort(byUrgency).map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="font-mono">{f.accountId}</span>
              <span className="text-ink-muted">{f.bankId === bank.id ? 'your bank' : issuerName(f.bankId)}</span>
              <span className="font-mono tabular-nums">{formatTaka(f.amount)}</span>
              <FreezeState freeze={f} />
              {f.basis && <SourceCitation documentId={f.basis} />}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Where the case stands, before any scrolling. Everything here is read from the case itself. */
export default function CaseBrief({ item, steps, freezes, bank, onJump }) {
  const decisions = steps.filter(isDecision)
  const latest = decisions.at(-1)
  const blocked = steps.filter(isBlocked)
  const toReview = decisions.filter((s) => s.review?.reviewable && !s.review.verdict)
  const unsureStep = steps.findLast((s) => s.unsure)
  const closed = cityTime(item.closedCityAt)
  const summary = item.summary && item.summary !== item.title ? item.summary : null

  return (
    <section aria-label="Where this case stands" className="mt-4 divide-y divide-rule rounded-card border border-rule bg-surface text-sm shadow-card">
      {summary && <Row label="What happened"><p className="max-w-[68ch] leading-relaxed" {...bnProps(summary)}>{summary}</p></Row>}
      <Row label="Latest AI decision">
        {latest ? (
          <>
            <p className="font-medium" {...bnProps(latest.title)}>{readable(latest.title)}</p>
            {latest.detail && <p className="mt-0.5 max-w-[68ch] text-ink-muted line-clamp-2" {...bnProps(latest.detail)}>{latest.detail}</p>}
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-mono tabular-nums text-ink-muted">{cityTime(latest.cityAt)}</span>
              {latest.confidence != null && <span className="text-ink-muted">{Math.round(latest.confidence * 100)}% confidence</span>}
              <button type="button" onClick={() => onJump(latest.id)} className={jumpClass}>See why<span className="sr-only">: {readable(latest.title)}</span></button>
            </p>
          </>
        ) : (
          <p className="text-ink-muted">{item.status === 'closed' ? 'No AI decision was recorded.' : 'None yet. It appears here as soon as the system decides something.'}</p>
        )}
      </Row>
      <Row label="Money"><Money item={item} freezes={freezes} bank={bank} /></Row>
      {(item.unsureAbout.length > 0 || unsureStep) && (
        <Row label="Not sure about">
          <div className="text-warning">
            {item.unsureAbout.length > 0
              ? <ul className="max-w-[68ch] space-y-1">{item.unsureAbout.map((t, i) => <li key={i} className="flex gap-2"><Icon name="help" className="size-4 mt-0.5" /><span {...bnProps(t)}>{t}</span></li>)}</ul>
              : <p className="flex gap-2"><Icon name="help" className="size-4 mt-0.5" />At least one step was marked unsure.</p>}
          </div>
          {unsureStep && <button type="button" onClick={() => onJump(unsureStep.id)} className={`mt-1 ${jumpClass}`}>Go to the unsure step</button>}
        </Row>
      )}
      <Row label={item.status === 'closed' ? 'Result' : 'What happens next'}>
        <p>
          {item.status === 'closed'
            ? <>Case closed{closed && <> at city <span className="font-mono tabular-nums">{closed}</span></>}.</>
            : 'The system is still working on this case.'}
          {' '}Nothing waits for you.
        </p>
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {toReview.length > 0 && (
            <button type="button" onClick={() => onJump(toReview[0].id)} className={jumpClass}>
              {toReview.length} AI {toReview.length === 1 ? 'decision' : 'decisions'} open to your review (optional)
            </button>
          )}
          {blocked.length > 0 && (
            <button type="button" onClick={() => onJump(blocked[0].id)} className={jumpClass}>
              {blocked.length} AI {blocked.length === 1 ? 'proposal was' : 'proposals were'} blocked
            </button>
          )}
        </p>
      </Row>
      <p className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2 text-xs text-ink-muted">
        <span>Banks: {item.banks.join(', ')}</span>
        <span>LLM cost <span className="font-mono tabular-nums">${Number(item.costUsd ?? 0).toFixed(4)}</span></span>
        <Link to="/bank/freezes" className="underline">All freezes</Link>
      </p>
    </section>
  )
}
