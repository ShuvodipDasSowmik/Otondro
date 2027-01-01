import { useContext } from 'react'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { Stage } from './Concept.jsx'
import { MlContext } from './context.js'
import { panel, StepHeader } from './parts.jsx'
import { STATES as states } from './stages.js'

const FLOW = [
  ['A decision is made', 'The AI judge proposes, code checks it, the action is sent. Nobody waits for anything below.', 'today', [1]],
  ['shadow.observe(pattern, decision)', 'Called after each decision without being awaited. It logs the pattern and the prediction when SHADOW_MODEL is on and a model exists.', 'off', [5]],
  ['Officer reviews, when they choose to', 'Correct or wrong, with a reason. This is the only source of labels.', 'today', [2]],
  ['Training on reviewed decisions', 'npm run train-shadow fits one logistic regression in the server. Too few reviews train nothing.', 'today', [4]],
  ['shadow.predict(pattern)', 'Returns the probability that an officer calls the decision wrong, with the three facts that moved it most.', 'today', [5]],
  ['Shown to officers only', 'A muted note beside the decision. Never sent to the caller, the city or the AI judge.', 'none', [7]],
]

const NEVER = [
  ['shield', 'The code safety check', 'Every action still passes checkPlan. A prediction cannot permit or block anything.'],
  ['book', 'The bank’s rule documents', 'A freeze still needs a document in force and its exact proof.'],
  ['undo', 'Officer corrections', 'The existing field matching keeps working as it does, with or without this model.'],
]

export default function StepPlug() {
  const { stage } = useContext(MlContext)
  return (
    <>
      <StepHeader title="Where it plugs in">A side branch off the pipeline: it reads after the decision, and nothing flows back.</StepHeader>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ol className={panel}>
          {FLOW.map(([title, text, state, at], i) => {
            const [label, icon, tone] = states[state]
            return (
              <li key={title} className={cx(at.includes(stage) && 'rounded-card outline-2 outline-offset-4 outline-primary')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className={cx('min-w-0 break-words font-semibold', title.startsWith('shadow.') && 'font-mono text-sm')}>{title}</h3>
                  <span className={cx('inline-flex h-6 items-center gap-1 rounded-pill px-2 text-xs font-medium whitespace-nowrap', tone)}><Icon name={icon} className="size-3.5" />{label}</span>
                </div>
                <p className="mt-1 max-w-[62ch] text-sm text-ink-muted">{text}</p>
                {i < FLOW.length - 1 && <Icon name="chev-d" className="my-2 size-4 text-ink-faint" />}
              </li>
            )
          })}
        </ol>
        <Stage n={[7]}>
        <section aria-label="What it can never bypass" className={panel}>
          <h3 className="font-semibold">What it can never bypass</h3>
          <ul className="mt-3 space-y-4 text-sm">
            {NEVER.map(([icon, title, text]) => (
              <li key={title} className="flex gap-3">
                <Icon name={icon} className="size-5 text-primary" />
                <div><p className="font-medium">{title}</p><p className="text-ink-muted">{text}</p></div>
              </li>
            ))}
          </ul>
        </section>
        </Stage>
      </div>
    </>
  )
}
