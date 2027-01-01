import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { panel, StepHeader } from './parts.jsx'

const states = {
  today: ['In the code today', 'check', 'bg-success-tint text-success'],
  stub: ['Empty placeholder today', 'pause', 'bg-warning-tint text-warning'],
  none: ['Not built', 'x', 'border border-dashed border-rule-strong text-ink-muted'],
}

const FLOW = [
  ['A decision is made', 'The AI judge proposes, code checks it, the action is sent. Nobody waits for anything below.', 'today'],
  ['shadow.observe(pattern, decision)', 'Called after each decision without being awaited. It is meant to log the pattern and the prediction; today it logs nothing.', 'stub'],
  ['Officer reviews, when they choose to', 'Correct or wrong, with a reason. This is the only source of labels.', 'today'],
  ['Nightly batch training in mlserver', 'The statistics service receives the reviewed rows and fits one regression per kind of decision. Needs a new API contract entry and a place to keep logs.', 'none'],
  ['shadow.predict(pattern)', 'Would return the probability that an officer calls the decision wrong. Today it returns nothing.', 'stub'],
  ['Shown to officers only', 'A muted note beside the decision. Never sent to the caller, the city or the AI judge.', 'none'],
]

const NEVER = [
  ['shield', 'The code safety check', 'Every action still passes checkPlan. A prediction cannot permit or block anything.'],
  ['book', 'The bank’s rule documents', 'A freeze still needs a document in force and its exact proof.'],
  ['undo', 'Officer corrections', 'The existing field matching keeps working as it does, with or without this model.'],
]

export default function StepPlug() {
  return (
    <>
      <StepHeader title="Where it would plug in">A side branch off the pipeline: it reads after the decision, and nothing flows back.</StepHeader>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ol className={panel}>
          {FLOW.map(([title, text, state], i) => {
            const [label, icon, tone] = states[state]
            return (
              <li key={title}>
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
      </div>
    </>
  )
}
