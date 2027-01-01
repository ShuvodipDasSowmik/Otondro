import { useState } from 'react'
import DataTable from '../../components/DataTable.jsx'
import Icon from '../../components/Icon.jsx'
import TargetProgress from '../corrections/TargetProgress.jsx'
import { panel, StepHeader } from './parts.jsx'
import { BANKS, COUNTS, CRITERIA, TARGETS, WEEKS } from './sampleData.js'

const LOW = 50
const x = (i) => ((i + 0.5) / WEEKS.length) * 100
const y = (value) => 100 - ((value - LOW) / (100 - LOW)) * 100
const line = (key) => WEEKS.map((w, i) => `${x(i)},${y(w[key])}`).join(' ')

/** One axis, two lines. Each week is a button, so the figures are reachable by pointer, touch and keyboard. */
function Agreement() {
  const [at, setAt] = useState(WEEKS.length - 1)
  const week = WEEKS[at]
  return (
    <figure className="mt-3">
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-5 bg-ai" />Shadow model</span>
        <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="w-5 border-t-2 border-dashed border-ink-muted" />Always answering “right” (no model)</span>
      </figcaption>
      <p aria-live="polite" className="mt-3 text-sm tabular-nums">
        Week {week.week}: shadow <span className="font-mono font-medium">{week.shadow}%</span>, no model <span className="font-mono font-medium">{week.baseline}%</span>, {week.n} new reviews
      </p>
      <div className="mt-3 flex gap-2">
        <div aria-hidden="true" className="relative h-40 w-9 shrink-0 font-mono text-xs text-ink-muted">
          {[100, 75, 50].map((v) => <span key={v} className="absolute end-0 -translate-y-1/2" style={{ top: `${y(v)}%` }}>{v}%</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-40">
            <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible fill-none">
              {[100, 75, 50].map((v) => <line key={v} x1="0" x2="100" y1={y(v)} y2={y(v)} className="stroke-rule" vectorEffect="non-scaling-stroke" />)}
              <line x1={x(at)} x2={x(at)} y1="0" y2="100" className="stroke-rule-strong" vectorEffect="non-scaling-stroke" />
              <polyline points={line('baseline')} className="stroke-ink-muted" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
              <polyline points={line('shadow')} className="stroke-ai" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
            <span aria-hidden="true" className="absolute size-2.5 -translate-1/2 rounded-pill bg-ai ring-2 ring-surface" style={{ left: `${x(at)}%`, top: `${y(week.shadow)}%` }} />
            <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${WEEKS.length}, 1fr)` }}>
              {WEEKS.map((w, i) => (
                <button key={w.week} type="button" aria-pressed={at === i} aria-label={`Week ${w.week}`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)} className="rounded-control focus-visible:-outline-offset-2" />
              ))}
            </div>
          </div>
          <div aria-hidden="true" className="mt-1 grid font-mono text-xs text-ink-muted" style={{ gridTemplateColumns: `repeat(${WEEKS.length}, 1fr)` }}>
            {WEEKS.map((w) => <span key={w.week} className="text-center">{w.week}</span>)}
          </div>
          <p className="text-center text-xs text-ink-muted">Week (sample)</p>
        </div>
      </div>
    </figure>
  )
}

const number = (index, key, header) => ({ key, header, align: 'end', render: (r) => <span className="font-mono">{r[index]}</span> })
const bankColumns = [
  { key: 'bank', header: 'Bank', render: (r) => r[0] },
  number(1, 'reviewed', 'Reviewed'),
  number(2, 'wrong', 'Marked wrong'),
]

export default function StepReadiness() {
  return (
    <>
      <StepHeader title="Watch it for a long time before trusting it">
        Agreement means the shadow model’s guess matched the officer’s verdict, guessed before the officer reviewed. Officers choose what to review, so even this is not a fair sample of all decisions.
      </StepHeader>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section aria-label="Agreement with officers over time" className={panel}>
          <h3 className="font-semibold">Agreement with officers <span className="font-normal text-ink-muted">(sample)</span></h3>
          <Agreement />
          <p className="mt-3 text-sm">It is barely above the dashed line. Most reviews say “right”, so a high percentage alone proves nothing.</p>
        </section>
        <section aria-label="Labels collected" className="min-w-0 space-y-4">
          <div className={panel}>
            <h3 className="font-semibold">Labels collected <span className="font-normal text-ink-muted">(sample)</span></h3>
            <p className="mt-1 mb-3 text-sm text-ink-muted">{COUNTS.decisions} AI decisions, {COUNTS.decisions - COUNTS.reviewed} not reviewed. Those are not labels.</p>
            <TargetProgress counts={COUNTS} targets={TARGETS} />
          </div>
          <DataTable stack={false} className="[&_table]:min-w-0" label="Labels by bank, sample" columns={bankColumns} rows={BANKS} rowKey={(r) => r[0]} />
        </section>
      </div>
      <section aria-label="Go-live criteria" className={`mt-5 ${panel}`}>
        <h3 className="font-semibold">Before it may influence anything</h3>
        <p className="mt-1 text-sm text-ink-muted">All must be met. In this sample: 0 of {CRITERIA.length}.</p>
        <ul className="mt-3 divide-y divide-rule text-sm">
          {CRITERIA.map(([criterion, now]) => (
            <li key={criterion} className="grid gap-x-6 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_6rem]">
              <span>{criterion}</span>
              <span className="text-ink-muted">{now}</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-danger sm:justify-end"><Icon name="x" />Not met</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
