import { useState } from 'react'
import { Link } from 'react-router-dom'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { effects } from '../corrections/labels.js'
import { humanize } from '../documents/format.js'
import { AttachmentChip, Evidence, InjectionFlag, pillClass, UncertaintyNote } from './CaseParts.jsx'
import { bnProps, cityTime } from './format.js'

const actors = {
  event: ['Event', 'activity', 'bg-surface border border-rule-strong'],
  ai: ['AI', 'sparkle', 'bg-ai-tint text-ai'],
  action: ['Action', 'arrow-r', 'bg-surface border border-rule-strong'],
  result: ['Result', 'check', 'bg-success-tint text-success'],
  caller: ['Caller', 'message', 'bg-surface border border-rule-strong'],
  officer: ['Officer', 'user', 'bg-primary-tint text-primary'],
  system: ['System', 'server', 'bg-sunk'],
}

/** REQUEST_FREEZE -> Request freeze; ordinary sentences are left alone. */
const readable = (text) => (text && /^[A-Z_]+$/.test(text) ? humanize(text) : text)

function confidenceLevel(value) {
  if (value >= 0.8) return ['High', 'bg-primary-tint text-primary']
  if (value >= 0.5) return ['Medium', 'bg-warning-tint text-warning']
  return ['Low', 'bg-danger-tint text-danger']
}

function Confidence({ value }) {
  const [label, tone] = confidenceLevel(value)
  return (
    <p className="flex items-center gap-2 text-sm">
      <span className="font-medium">Confidence</span>
      <span className={cx(pillClass, tone)}>{label} · {Math.round(value * 100)}%</span>
    </p>
  )
}

function Factors({ items, icon, tone, label }) {
  return items.map((text, i) => (
    <li key={`${label}${i}`} className="flex gap-2">
      <Icon name={icon} className={cx('size-4 mt-0.5', tone)} />
      <span {...bnProps(text)}><span className="sr-only">{label}: </span>{text}</span>
    </li>
  ))
}

function WhyThisDecision({ step }) {
  const { factorsFor = [], factorsAgainst = [] } = step.data
  return (
    <section className="rounded-card border border-rule bg-surface shadow-card">
      <h3 className="flex items-center gap-2 px-4 pt-4 text-sm font-medium text-ai">
        <Icon name="sparkle" />Why: {readable(step.title)}
      </h3>
      {step.detail && <p className="px-4 pt-2 text-sm leading-relaxed max-w-[62ch]" {...bnProps(step.detail)}>{step.detail}</p>}
      {(step.documentId || step.evidenceIds?.length > 0) && (
        <div className="px-4 pt-3"><Evidence ids={step.evidenceIds} documentId={step.documentId} /></div>
      )}
      {step.result && <p className="px-4 pt-3 text-sm text-ink-muted">{readable(step.result)}</p>}
      <div className="mt-4 border-t border-rule px-4 py-3 text-sm">
        {step.confidence != null && <Confidence value={step.confidence} />}
        {factorsFor.length + factorsAgainst.length > 0 ? (
          <ul className="mt-2 space-y-1 text-ink-muted">
            <Factors items={factorsFor} icon="check" tone="text-success" label="For" />
            <Factors items={factorsAgainst} icon="help" tone="text-warning" label="Against" />
          </ul>
        ) : (
          <p className="mt-2 text-ink-muted">No factors were recorded.</p>
        )}
      </div>
    </section>
  )
}

/** Text that tried to give the system orders, in whichever shape the step carries it. */
function injectionSnippets({ data }) {
  const found = data?.injection ?? data?.givesOrders
  if (!found || found.flagged === false) return null
  if (typeof found === 'string') return [found]
  if (Array.isArray(found)) return found.length ? found : null
  return found.snippets ?? data.snippets ?? []
}

function Correction({ value }) {
  const c = typeof value === 'object' ? value : { reason: typeof value === 'string' ? value : null }
  const effect = effects[c.effect]
  return (
    <div className="rounded-card border border-ai/25 bg-ai-tint p-4 text-sm break-words">
      <p className="flex items-center gap-2 font-semibold text-ai"><Icon name="undo" />Officer correction of a similar case</p>
      {c.reason && <p className="mt-1 max-w-[62ch]" {...bnProps(c.reason)}>{c.reason}</p>}
      {c.conflict
        ? <p className="mt-2 font-medium text-warning">Conflicting corrections — no effect. This decision is marked unsure.</p>
        : effect && <p className="mt-2 max-w-[62ch]"><span className="font-medium">Effect, {effect[0].toLowerCase()}:</span> {effect[3]}</p>}
      {c.matchedOn?.length > 0 && <p className="mt-1 text-ink-muted">Matched on {c.matchedOn.join(', ')}</p>}
      {c.id && <Link to={`/bank/corrections#${c.id}`} className="mt-2 inline-block rounded-control text-primary underline">View this correction</Link>}
    </div>
  )
}

function CaseStep({ step, reviewSlot }) {
  const data = step.data ?? {}
  const blocked = Boolean(data.blocked) || step.title.startsWith('AI proposed')
  const why = !blocked && (data.factorsFor || data.factorsAgainst)
  const snippets = injectionSnippets(step)
  let [actor, icon, tone] = actors[step.actor] ?? actors.system
  if (blocked) [actor, icon, tone] = ['Guard', 'shield', 'bg-danger-tint text-danger']
  else if (step.actor === 'action' && /freeze/i.test(step.title)) [icon, tone] = ['lock', 'bg-freeze-tint text-freeze']

  return (
    <li className="ps-6 relative min-w-0 break-words">
      <span className={cx('absolute -start-3 top-0 inline-flex size-6 items-center justify-center rounded-pill', tone)}>
        <Icon name={icon} className="size-3.5" />
      </span>
      <p className="flex min-h-6 items-center gap-2 text-sm">
        <span className="font-medium">{actor}</span>
        <span className="font-mono tabular-nums text-ink-muted">{cityTime(step.cityAt)}</span>
      </p>
      <div className="mt-1 space-y-2">
        {why ? (
          <WhyThisDecision step={step} />
        ) : (
          <div className={cx(blocked && 'rounded-card border border-dashed border-danger/50 bg-danger-tint/50 p-3')}>
            {blocked && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-danger">Blocked proposal · not carried out</p>}
            <p className="font-medium" {...bnProps(step.title)}>{readable(step.title)}</p>
            {step.detail && !data.correction && <p className="mt-0.5 max-w-[62ch] text-sm text-ink-muted whitespace-pre-wrap" {...bnProps(step.detail)}>{step.detail}</p>}
            {typeof data.blocked === 'string' && <p className="mt-1 text-sm text-danger">{data.blocked}</p>}
            {step.result && <p className="mt-0.5 text-sm">Result: {readable(step.result)}</p>}
            {(step.documentId || step.evidenceIds?.length > 0) && (
              <div className="mt-2"><Evidence ids={step.evidenceIds} documentId={step.documentId} /></div>
            )}
            {step.confidence != null && <div className="mt-2"><Confidence value={step.confidence} /></div>}
          </div>
        )}
        {data.attachments?.map((file, i) => <AttachmentChip key={file.id ?? i} file={file} />)}
        {snippets && <InjectionFlag snippets={snippets} />}
        {data.correction && <Correction value={data.correction} />}
        {step.unsure && !data.correction?.conflict && <UncertaintyNote items={data.unsureAbout} />}
        {/* Officer review controls attach here, under decisions only. */}
        {isDecision(step) && reviewSlot && <div data-slot="review">{reviewSlot(step)}</div>}
      </div>
    </li>
  )
}

const isDecision = (step) => Boolean(step.data?.factorsFor || step.data?.factorsAgainst) && !step.data.blocked
// What is left when an officer only wants the turning points.
const isKey = (step) => isDecision(step) || step.unsure || step.data?.blocked || step.data?.correction || step.title.startsWith('AI proposed') || injectionSnippets(step)

/** reviewSlot(step): optional controls rendered under each AI decision. */
export default function Timeline({ steps, open, reviewSlot }) {
  const [keyOnly, setKeyOnly] = useState(false)
  const keySteps = steps.filter(isKey)
  const shown = keyOnly ? keySteps : steps
  return (
    <>
      {keySteps.length > 0 && keySteps.length < steps.length && (
        <div role="group" aria-label="Which steps to show" className="mb-5 inline-flex gap-1 rounded-control bg-sunk p-1 text-sm">
          {[[false, `All steps ${steps.length}`], [true, `Decisions and warnings ${keySteps.length}`]].map(([value, label]) => (
            <button key={label} type="button" aria-pressed={keyOnly === value} onClick={() => setKeyOnly(value)} className="rounded-control px-3 py-1 tabular-nums text-ink-muted aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-card">
              {label}
            </button>
          ))}
        </div>
      )}
      <ol className="relative ms-3 border-s border-rule-strong space-y-6">
        {shown.map((step) => <CaseStep key={step.id} step={step} reviewSlot={reviewSlot} />)}
        {open && (
          <li className="ps-6 relative">
            <span className="absolute -start-3 top-0 inline-flex size-6 items-center justify-center rounded-pill bg-ai text-on-primary">
              <Icon name="spinner" className="size-3.5 animate-spin" />
            </span>
            <p className="font-medium text-ai">Case still open</p>
            <p className="text-sm text-ink-muted">New steps appear here on their own.</p>
          </li>
        )}
      </ol>
    </>
  )
}
