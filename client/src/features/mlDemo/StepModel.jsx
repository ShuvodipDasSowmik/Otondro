import { useState } from 'react'
import { cx } from '../../components/cx.js'
import DataTable from '../../components/DataTable.jsx'
import { panel, percent, Segmented, StepHeader } from './parts.jsx'
import { MODELS } from './sampleData.js'

const LARGEST = 1.4

/** Diverging bars around zero. The words and the signed number carry the meaning; colour only repeats it. */
function Weights({ weights }) {
  const rows = Object.entries(weights).sort((a, b) => Math.abs(b[1][0]) - Math.abs(a[1][0])).slice(0, 7)
  return (
    <figure>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm bg-freeze" />Left: officers tend to agree</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm bg-warning" />Right: officers tend to say wrong</span>
      </figcaption>
      <ul className="mt-3 text-sm">
        {rows.map(([key, [w, words]]) => (
          <li key={key} title={`${words}: weight ${w}`} className="grid items-center gap-x-4 gap-y-1 border-t border-rule py-2 hover:bg-sunk sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3.5rem]">
            <span className="max-sm:col-span-2">{words}</span>
            <span aria-hidden="true" className="relative h-3 max-sm:col-start-1">
              <span className="absolute -inset-y-1 start-1/2 w-px bg-rule-strong" />
              <span
                className={cx('absolute h-3', w > 0 ? 'start-1/2 rounded-e-[4px] bg-warning' : 'end-1/2 rounded-s-[4px] bg-freeze')}
                style={{ width: `${(Math.abs(w) / LARGEST) * 50}%` }}
              />
            </span>
            <span className="text-end font-mono tabular-nums">{w > 0 ? '+' : '−'}{Math.abs(w).toFixed(1)}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

const calibrationColumns = [
  { key: 'said', header: 'Model said “wrong” with', render: (r) => <span className="font-mono">{r[0]}</span> },
  { key: 'n', header: 'Held-out decisions', align: 'end', render: (r) => <span className="font-mono">{r[1]}</span> },
  { key: 'wrong', header: 'Officers said wrong', align: 'end', render: (r) => <span className="font-mono">{r[2]} ({percent(r[2] / r[1])})</span> },
]

export default function StepModel() {
  const [type, setType] = useState('freeze')
  const m = MODELS[type]
  const facts = [
    ['Training rows', `${m.reviewed - m.heldOut}`, `${m.reviewed} reviewed, ${m.heldOut} held out`],
    ['Marked wrong', `${m.wrong}`, `of ${m.reviewed} reviewed`],
    ['Held-out accuracy', percent(m.modelRight / m.heldOut), `${m.modelRight} of ${m.heldOut}`],
    ['Always answering “right”', percent(m.alwaysRight / m.heldOut), `${m.alwaysRight} of ${m.heldOut}, no model`],
  ]
  return (
    <>
      <StepHeader title="Logistic regression: would an officer mark this decision wrong?">
        One small model per kind of decision. Each fact adds to or takes from the score, so every prediction can be explained. A weight is a pattern in past reviews, not a cause.
      </StepHeader>
      <Segmented label="Decision type" options={Object.entries(MODELS).map(([id, model]) => [id, model.label])} value={type} onChange={setType} />
      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Largest weights" className={panel}>
          <h3 className="font-semibold">What pushes the prediction most <span className="font-normal text-ink-muted">(sample weights)</span></h3>
          <div className="mt-3"><Weights weights={m.weights} /></div>
        </section>
        <section aria-label="How good it is" className="min-w-0 space-y-4">
          <div className={panel}>
            <h3 className="font-semibold">How good it is <span className="font-normal text-ink-muted">(sample numbers)</span></h3>
            <dl className="mt-3 grid grid-cols-2 gap-4 text-sm">
              {facts.map(([label, value, note]) => (
                <div key={label}>
                  <dt className="text-xs text-ink-muted">{label}</dt>
                  <dd className="mt-0.5 font-mono text-xl font-medium tabular-nums">{value}</dd>
                  <dd className="text-xs text-ink-muted">{note}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 border-t border-rule pt-3 text-sm">
              {m.modelRight > m.alwaysRight
                ? 'One decision better than no model at all. That is not evidence it works.'
                : 'No better than always answering “right”. This model has learned nothing useful yet.'}
            </p>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Calibration <span className="font-normal text-ink-muted">(sample)</span></h3>
            <DataTable stack={false} className="[&_table]:min-w-0 [&_td]:px-3 [&_th]:px-3" label="Calibration on held-out decisions" columns={calibrationColumns} rows={m.calibration} rowKey={(r) => r[0]} />
            <p className="mt-2 text-xs text-ink-muted">With so few decisions in a group, one officer’s verdict moves a figure by many points.</p>
          </div>
        </section>
      </div>
    </>
  )
}
