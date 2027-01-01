import { Link } from 'react-router-dom'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { effects } from '../corrections/labels.js'
import { AttachmentChip, Evidence, InjectionFlag, pillClass, UncertaintyNote } from './CaseParts.jsx'
import { bnProps, cityTime, sinceOpened } from './format.js'
import { groupSteps, injectionSnippets, isBlocked, isDecision, isKey, readable } from './steps.js'

const actors = {
  event: ['Event', 'activity', 'bg-surface border border-rule-strong'],
  ai: ['AI', 'sparkle', 'bg-ai-tint text-ai'],
  action: ['Action', 'arrow-r', 'bg-surface border border-rule-strong'],
  result: ['Result', 'check', 'bg-success-tint text-success'],
  caller: ['Caller', 'message', 'bg-surface border border-rule-strong'],
  officer: ['Officer', 'user', 'bg-primary-tint text-primary'],
  system: ['System', 'server', 'bg-sunk'],
}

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

function Factors({ heading, items, icon, tone }) {
  if (items.length === 0) return null
  return (
    <div>
      <h4 className="font-medium">{heading}</h4>
      <ul className="mt-1 space-y-1">
        {items.map((text, i) => (
          <li key={i} className="flex gap-2">
            <Icon name={icon} className={cx('size-4 mt-0.5', tone)} />
            <span {...bnProps(text)}>{text}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function WhyThisDecision({ step, onOpen }) {
  const { factorsFor = [], factorsAgainst = [] } = step.data
  return (
    <section className="rounded-card border border-rule bg-surface shadow-card">
      <div className="px-4 pt-4">
        <h3 className="flex items-start gap-2 font-semibold text-ai">
          <Icon name="sparkle" className="size-4 mt-1" /><span {...bnProps(step.title)}>{readable(step.title)}</span>
        </h3>
        {step.detail && <p className="mt-2 text-sm leading-relaxed max-w-[62ch]" {...bnProps(step.detail)}>{step.detail}</p>}
        {step.confidence != null && <div className="mt-2"><Confidence value={step.confidence} /></div>}
      </div>
      {factorsFor.length + factorsAgainst.length > 0 ? (
        <div className="mt-3 grid gap-3 px-4 text-sm sm:grid-cols-2">
          <Factors heading="For" items={factorsFor} icon="check" tone="text-success" />
          <Factors heading="Against or unsure" items={factorsAgainst} icon="help" tone="text-warning" />
        </div>
      ) : (
        <p className="mt-3 px-4 text-sm text-ink-muted">No factors were recorded.</p>
      )}
      {(step.documentId || step.evidenceIds?.length > 0 || step.result) && (
        <div className="mt-3 space-y-2 border-t border-rule px-4 py-3 text-sm">
          {(step.documentId || step.evidenceIds?.length > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ink-muted">Rests on</span>
              <Evidence ids={step.evidenceIds} documentId={step.documentId} onOpen={onOpen} />
            </div>
          )}
          {step.result && <p className="text-ink-muted">Result: {readable(step.result)}</p>}
        </div>
      )}
      {(!step.documentId && !step.evidenceIds?.length && !step.result) && <div className="h-4" />}
    </section>
  )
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

const dot = 'absolute -start-3 top-0 inline-flex size-6 items-center justify-center rounded-pill'

function StepTime({ step, opened }) {
  const after = sinceOpened(step.cityAt, opened)
  return (
    <span className="font-mono tabular-nums text-ink-muted">
      {cityTime(step.cityAt)}{after && <span className="text-xs"> · {after}</span>}
    </span>
  )
}

function CaseStep({ step, opened, fresh, reviewSlot, onOpen }) {
  const data = step.data ?? {}
  const blocked = isBlocked(step)
  const why = !blocked && (data.factorsFor || data.factorsAgainst)
  const snippets = injectionSnippets(step)
  // A routine step is one quiet line, so the turning points stand out of the column.
  const routine = !isKey(step)
  let [actor, icon, tone] = actors[step.actor] ?? actors.system
  if (blocked) [actor, icon, tone] = ['Guard', 'shield', 'bg-danger-tint text-danger']
  else if (step.actor === 'action' && /freeze/i.test(step.title)) [icon, tone] = ['lock', 'bg-freeze-tint text-freeze']
  const evidence = (step.documentId || step.evidenceIds?.length > 0) && (
    <div className="mt-2"><Evidence ids={step.evidenceIds} documentId={step.documentId} onOpen={onOpen} /></div>
  )

  return (
    <li id={`step-${step.id}`} tabIndex={-1} className={cx('ps-6 relative min-w-0 break-words scroll-mt-24 rounded-control', fresh && 'bg-primary-tint/60')}>
      <span className={cx(dot, tone)}><Icon name={icon} className="size-3.5" /></span>
      <p className="flex min-h-6 flex-wrap items-center gap-x-2 text-sm">
        <span className="font-medium">{actor}</span>
        <StepTime step={step} opened={opened} />
        {fresh && <span className="text-xs font-medium text-primary">New</span>}
      </p>
      <div className="mt-1 space-y-2">
        {why ? (
          <WhyThisDecision step={step} onOpen={onOpen} />
        ) : blocked ? (
          <div className="rounded-card border border-dashed border-danger/50 bg-danger-tint/50 p-3 text-sm">
            <p className="text-xs font-semibold text-danger">Blocked proposal · not carried out</p>
            {typeof data.action === 'string' && data.reason ? (
              <>
                <p className="mt-1 font-medium">AI proposed: {readable(data.action)}</p>
                <p className="mt-0.5 max-w-[62ch]" {...bnProps(data.reason)}>Blocked because: {data.reason}</p>
              </>
            ) : (
              <>
                <p className="mt-1 font-medium" {...bnProps(step.title)}>{readable(step.title)}</p>
                {step.detail && <p className="mt-0.5 max-w-[62ch] text-ink-muted whitespace-pre-wrap" {...bnProps(step.detail)}>{step.detail}</p>}
                {typeof data.blocked === 'string' && <p className="mt-1 text-danger">{data.blocked}</p>}
              </>
            )}
            {step.result && <p className="mt-0.5">Result: {readable(step.result)}</p>}
            {evidence}
          </div>
        ) : (
          <div className={cx(routine && 'text-sm')}>
            {!(data.correction && /correction/i.test(step.title)) && <p className={cx(!routine && 'font-medium')} {...bnProps(step.title)}>{readable(step.title)}</p>}
            {step.detail && !data.correction && <p className="mt-0.5 max-w-[62ch] text-sm text-ink-muted whitespace-pre-wrap" {...bnProps(step.detail)}>{step.detail}</p>}
            {step.result && <p className="mt-0.5 text-sm">Result: {readable(step.result)}</p>}
            {evidence}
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

function WatchHits({ hits, opened, fresh, onOpen }) {
  return (
    <li className="relative ps-6">
      <span className={cx(dot, actors.event[2])}><Icon name="activity" className="size-3.5" /></span>
      <details className="text-sm">
        <summary className="min-h-6 w-fit cursor-pointer rounded-control">
          <span className="font-medium">{hits.length} transfers seen on watched accounts</span>{' '}
          <span className="font-mono tabular-nums text-ink-muted">{cityTime(hits[0].cityAt)} to {cityTime(hits.at(-1).cityAt)}</span>
        </summary>
        <ol className="relative mt-3 space-y-4">
          {hits.map((step) => <CaseStep key={step.id} step={step} opened={opened} fresh={fresh.has(step.id)} onOpen={onOpen} />)}
        </ol>
      </details>
    </li>
  )
}

/** reviewSlot(step): optional controls rendered under each AI decision. */
export default function Timeline({ steps, opened, open, keyOnly, onKeyOnly, fresh, reviewSlot, onOpen }) {
  const keySteps = steps.filter(isKey)
  const shown = keyOnly ? keySteps : groupSteps(steps)
  return (
    <>
      {keySteps.length > 0 && keySteps.length < steps.length && (
        <div role="group" aria-label="Which steps to show" className="mb-5 inline-flex flex-wrap gap-1 rounded-control bg-sunk p-1 text-sm">
          {[[false, `All steps ${steps.length}`], [true, `Decisions and warnings ${keySteps.length}`]].map(([value, label]) => (
            <button key={label} type="button" aria-pressed={keyOnly === value} onClick={() => onKeyOnly(value)} className="rounded-control px-3 py-1 tabular-nums text-ink-muted aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-card">
              {label}
            </button>
          ))}
        </div>
      )}
      <ol className="relative ms-3 border-s border-rule-strong space-y-5">
        {shown.map((step) => (step.hits
          ? <WatchHits key={step.id} hits={step.hits} opened={opened} fresh={fresh} onOpen={onOpen} />
          : <CaseStep key={step.id} step={step} opened={opened} fresh={fresh.has(step.id)} reviewSlot={reviewSlot} onOpen={onOpen} />))}
        {open && (
          <li className="ps-6 relative">
            <span className={cx(dot, 'bg-ai text-on-primary')}>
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
