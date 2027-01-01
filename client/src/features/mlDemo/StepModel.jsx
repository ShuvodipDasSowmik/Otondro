import { useState } from 'react'
import { Concepts, Stage } from './Concept.jsx'
import { MiniTable, panel, percent, Segmented, StepHeader } from './parts.jsx'
import { MODELS } from './sampleData.js'
import Weights from './Weights.jsx'

const calibrationColumns = [
  ['Model said “wrong”', (r) => <span className="font-mono">{r[0]}</span>],
  ['Held-out decisions', (r) => <span className="font-mono">{r[1]}</span>],
  ['Officers said wrong', (r) => <span className="font-mono">{r[2]} ({percent(r[2] / r[1])})</span>],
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
        Each fact adds to or takes from the score, so every prediction can be explained. A weight is a pattern in past reviews, not a cause.
      </StepHeader>
      <Segmented label="Decision type" options={Object.entries(MODELS).map(([id, model]) => [id, model.label])} value={type} onChange={setType} />
      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Stage n={[4]}>
        <section aria-label="Largest weights" className={panel}>
          <h3 className="font-semibold">What pushes the prediction most <span className="font-normal text-ink-muted">(sample weights)</span></h3>
          <div className="mt-3"><Weights rows={Object.entries(m.weights).sort((a, b) => Math.abs(b[1][0]) - Math.abs(a[1][0])).slice(0, 7).map(([key, [w, words]]) => [key, w, words])} /></div>
          <Concepts ids={['logistic', 'loss', 'descent', 'weighting', 'why']} className="mt-4" />
        </section>
        </Stage>
        <Stage n={[6]}>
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
            <MiniTable label="Calibration on held-out decisions" columns={calibrationColumns} rows={m.calibration} />
            <p className="mt-2 text-xs text-ink-muted">With so few decisions in a group, one officer’s verdict moves a figure by many points.</p>
          </div>
          <Concepts ids={['accuracy', 'calibration']} />
        </section>
        </Stage>
      </div>
    </>
  )
}
