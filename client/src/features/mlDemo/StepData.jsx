import { useState } from 'react'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { pillClass } from '../cases/CaseParts.jsx'
import { bnProps } from '../cases/format.js'
import { formatTaka } from '../documents/format.js'
import { Concepts, Stage } from './Concept.jsx'
import { panel, StepHeader } from './parts.jsx'
import { columnsOf, DECISIONS, FIELDS, WORDS } from './sampleData.js'

const verdicts = {
  WRONG: ['Marked wrong', 'x', 'bg-danger-tint text-danger'],
  CORRECT: ['Marked correct', 'check', 'bg-success-tint text-success'],
  NONE: ['Not reviewed', 'pause', 'border border-dashed border-rule-strong text-ink-muted'],
}

function Verdict({ review }) {
  const [label, icon, tone] = verdicts[review?.verdict ?? 'NONE']
  return <span className={cx(pillClass, tone)}><Icon name={icon} className="size-3.5" />{label}</span>
}

function Row({ item }) {
  const columns = columnsOf(item.pattern)
  const label = item.review && (item.review.verdict === 'WRONG' ? 1 : 0)
  return (
    <section aria-label={`Training row for ${item.id}`} aria-live="polite" className={cx(panel, 'min-w-0')}>
      <h3 className="font-semibold">What the system keeps from {item.id}</h3>
      <p className="mt-1 text-sm text-ink-muted">A pattern of the case: no names, phone numbers or account ids, and not the caller’s words.</p>
      <dl className="mt-4 divide-y divide-rule border-y border-rule text-sm">
        {FIELDS.map(([field, name]) => (
          <div key={field} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className="text-ink-muted">{name}</dt>
            <dd className="flex flex-wrap gap-1.5">
              {columns.filter((c) => c.field === field && c.on).map((c) => (
                <span key={c.key} className="inline-flex items-center gap-2 rounded-control bg-sunk px-2 py-0.5">
                  {WORDS[c.value] ?? c.value}<span className="font-mono font-medium" aria-label="is 1">1</span>
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer rounded-control text-primary">All {columns.length} columns as the model reads them</summary>
        <ul className="mt-2 grid gap-x-6 font-mono text-xs sm:grid-cols-2">
          {columns.map((c) => (
            <li key={c.key} className={cx('flex justify-between gap-3 border-b border-rule py-1', !c.on && 'text-ink-faint')}>
              <span className="min-w-0 break-all">{c.key}</span><span className={cx(c.on && 'font-medium')}>{c.on}</span>
            </li>
          ))}
        </ul>
      </details>
      <div className={cx('mt-4 rounded-card border p-4 text-sm', label == null ? 'border-dashed border-rule-strong' : label ? 'border-danger/30 bg-danger-tint' : 'border-success/30 bg-success-tint')}>
        {label == null ? (
          <>
            <p className="font-semibold">No label. This row is left out of training.</p>
            <p className="mt-1 text-ink-muted">Not reviewed is never a label. Silence is not agreement.</p>
          </>
        ) : (
          <>
            <p className="font-semibold">Label <span className="font-mono">{label}</span>: the officer said {label ? 'wrong' : 'correct'}</p>
            {item.review.reason && <p className="mt-1">Reason: {item.review.reason}.</p>}
          </>
        )}
      </div>
    </section>
  )
}

export default function StepData() {
  const [id, setId] = useState(DECISIONS[0].id)
  const item = DECISIONS.find((d) => d.id === id)
  return (
    <>
      <StepHeader title="An officer’s review becomes a labelled row">
        The facts of the decision are the inputs. The officer’s verdict is the answer the model learns to predict. Pick a decision.
      </StepHeader>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Stage n={[2]}>
        <ul aria-label="Sample decisions" className="space-y-2">
          {DECISIONS.map((d) => (
            <li key={d.id}>
              <button type="button" aria-pressed={d.id === id} onClick={() => setId(d.id)} className={cx('w-full rounded-card border bg-surface p-3 text-start text-sm hover:bg-sunk', d.id === id ? 'border-primary ring-2 ring-primary' : 'border-rule')}>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{d.action} · <span className="font-mono">{formatTaka(d.amount)}</span> · {d.pattern.bank}</span>
                  <Verdict review={d.review} />
                </span>
                <span className="mt-1 block text-ink-muted" {...bnProps(d.said)}>“{d.said}”</span>
              </button>
            </li>
          ))}
        </ul>
        </Stage>
        <Stage n={[3]}>
          <Row item={item} />
          <Concepts ids={['onehot']} className="mt-4" />
        </Stage>
      </div>
    </>
  )
}
