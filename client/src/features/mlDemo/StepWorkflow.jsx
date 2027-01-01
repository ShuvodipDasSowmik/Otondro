import { useContext } from 'react'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { Concepts } from './Concept.jsx'
import { MlContext } from './context.js'
import { panel, StepHeader } from './parts.jsx'
import { STAGES, STATES } from './stages.js'

function State({ state }) {
  const [label, icon, tone] = STATES[state]
  return <span className={cx('inline-flex h-6 items-center gap-1 rounded-pill px-2 text-xs font-medium whitespace-nowrap', tone)}><Icon name={icon} className="size-3.5" />{label}</span>
}

function Detail({ stage, steps, onOpen }) {
  return (
    <div className="text-sm">
      <p className="leading-relaxed">{stage.detail}</p>
      <p className="mt-3 text-ink-muted">Highlighted in:</p>
      <ul className="mt-1 flex flex-wrap gap-2">
        {steps.filter((s) => stage.steps.includes(s.id)).map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onOpen(s.id)} className="inline-flex items-center gap-1.5 rounded-control border border-rule-strong bg-surface px-2.5 py-1 font-medium hover:bg-sunk">
              {s.label}<Icon name="arrow-r" className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {stage.concepts.length > 0 && <Concepts ids={stage.concepts} className="mt-4" />}
    </div>
  )
}

export default function StepWorkflow({ steps, onOpen, onStage }) {
  const { stage } = useContext(MlContext)
  const selected = STAGES[(stage ?? 1) - 1]
  return (
    <>
      <StepHeader title="How the model would fit in">
        Officers’ verdicts teach a model that only watches. Seven stages, top to bottom. Pick one to see where it shows up in the walkthrough.
      </StepHeader>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ol aria-label="Workflow stages">
          {STAGES.map((s) => {
            const on = s === selected
            return (
              <li key={s.n}>
                <button type="button" aria-pressed={on} onClick={() => onStage(s.n)} className={cx('flex w-full gap-3 rounded-card border p-3 text-start', on ? 'border-primary bg-primary-tint ring-1 ring-primary' : 'border-rule bg-surface hover:bg-sunk')}>
                  <span className={cx('inline-flex size-7 shrink-0 items-center justify-center rounded-pill font-mono text-sm font-medium', on ? 'bg-primary text-on-primary' : 'border border-rule-strong')}>{s.n}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{s.title}</span><State state={s.state} /></span>
                    <span className="mt-0.5 block text-sm text-ink-muted">{s.short}</span>
                  </span>
                </button>
                {on && <div className="mt-2 px-3 pb-1 lg:hidden"><Detail stage={s} steps={steps} onOpen={onOpen} /></div>}
                {s.n < STAGES.length && <Icon name="chev-d" className="my-1 ms-[1.125rem] size-4 text-ink-faint" />}
              </li>
            )
          })}
        </ol>
        <section aria-label={`Stage ${selected.n}: ${selected.title}`} aria-live="polite" className={cx(panel, 'sticky top-16 max-lg:hidden')}>
          <h3 className="mb-2 font-display text-lg font-semibold">{selected.n}. {selected.title}</h3>
          <Detail stage={selected} steps={steps} onOpen={onOpen} />
        </section>
      </div>
    </>
  )
}
