import { useState } from 'react'
import Icon from '../../components/Icon.jsx'
import Toggle from '../../components/Toggle.jsx'
import { bnProps, cityTime } from '../cases/format.js'
import { Concepts, Stage } from './Concept.jsx'
import { percent, Segmented, StepHeader } from './parts.jsx'
import { CASES, predictSample } from './sampleData.js'

// A still copy of the case timeline's look. It is not the real component, so the sample and the real screen cannot break each other.
const actors = {
  caller: ['Caller', 'message', 'bg-surface border border-rule-strong'],
  ai: ['AI', 'sparkle', 'bg-ai-tint text-ai'],
  system: ['System', 'server', 'bg-sunk'],
  action: ['Action', 'lock', 'bg-freeze-tint text-freeze'],
}

function Why({ step }) {
  const { factorsFor, factorsAgainst } = step.data
  const factors = [
    ...factorsFor.map((text) => ['For', 'check', 'text-success', text]),
    ...factorsAgainst.map((text) => ['Against or unsure', 'help', 'text-warning', text]),
  ]
  return (
    <div className="rounded-card border border-rule bg-surface p-4 text-sm shadow-card">
      <h3 className="flex items-start gap-2 text-base font-semibold text-ai"><Icon name="sparkle" className="mt-1 size-4" />{step.title}</h3>
      <p className="mt-2 max-w-[62ch] leading-relaxed">{step.detail}</p>
      <p className="mt-2 font-medium">Confidence <span className="font-mono">{percent(step.confidence)}</span></p>
      <ul className="mt-2 space-y-1">
        {factors.map(([kind, icon, tone, text]) => (
          <li key={text} className="flex gap-2"><Icon name={icon} className={`mt-0.5 size-4 ${tone}`} /><span><span className="sr-only">{kind}: </span>{text}</span></li>
        ))}
      </ul>
    </div>
  )
}

function Step({ step, note }) {
  const [actor, icon, tone] = actors[step.actor]
  return (
    <li className="relative min-w-0 break-words ps-6">
      <span className={`absolute -start-3 top-0 inline-flex size-6 items-center justify-center rounded-pill ${tone}`}><Icon name={icon} className="size-3.5" /></span>
      <p className="flex min-h-6 items-center gap-2 text-sm">
        <span className="font-medium">{actor}</span>
        <span className="font-mono tabular-nums text-ink-muted">{cityTime(step.cityAt)}</span>
      </p>
      <div className="mt-1 space-y-2">
        {step.actor === 'ai' ? <Why step={step} /> : (
          <div>
            <p className="font-medium">{step.title}</p>
            {step.detail && <p className="mt-0.5 max-w-[62ch] text-sm text-ink-muted" {...bnProps(step.detail)}>{step.detail}</p>}
            {step.result && <p className="mt-0.5 text-sm">Result: {step.result}</p>}
          </div>
        )}
        {note}
      </div>
    </li>
  )
}

/** Deliberately muted and dashed: it hangs under the decision and nothing on the rail connects to it. */
function ShadowNote({ pattern }) {
  const { wrong, parts } = predictSample('freeze', pattern)
  const disagrees = wrong >= 0.5
  return (
    <aside aria-label="Shadow model, not used" className="ms-4 rounded-card border border-dashed border-rule-strong p-3 text-sm text-ink-muted sm:ms-8">
      <p className="flex flex-wrap items-center gap-2 font-medium">
        <Icon name="eye-off" />Shadow model (not used)
        <span className="inline-flex h-6 items-center rounded-pill bg-sunk px-2 text-xs">Sample</span>
      </p>
      <p className="mt-1 text-ink">
        <span className="font-mono font-medium">{percent(wrong)}</span> chance an officer would mark this decision wrong.{' '}
        <span className="font-medium">{disagrees ? 'Disagrees with the judge.' : 'Agrees with the judge.'}</span>
      </p>
      <p className="mt-1">Mostly because: {parts.slice(0, 2).map((p) => p[1].toLowerCase().replace('sim ', 'SIM ')).join('; ')}.</p>
      <p className="mt-2 border-t border-dashed border-rule-strong pt-2">Logged only. The decision, the safety check and the request below are the same without it.</p>
    </aside>
  )
}

export default function StepShadow() {
  const [id, setId] = useState(CASES[0].id)
  const [shown, setShown] = useState(true)
  const item = CASES.find((c) => c.id === id)
  return (
    <>
      <StepHeader title="In a case, it only watches">
        The AI judge and the code checks decide, as they do today. The shadow model writes its guess beside the decision. Switch it off: nothing else on the timeline changes.
      </StepHeader>
      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Segmented label="Sample case" options={CASES.map((c) => [c.id, c.label])} value={id} onChange={setId} />
        <Toggle label="Show the shadow note" checked={shown} onChange={setShown} />
      </div>
      <Stage n={[1, 5]}>
      <ol aria-label="Sample case timeline" className="relative ms-3 max-w-2xl space-y-6 border-s border-rule-strong">
        {item.steps.map((s) => <Step key={`${item.id}-${s.id}`} step={s} note={shown && s.id === item.decisionId && <ShadowNote pattern={item.pattern} />} />)}
      </ol>
      </Stage>
      <Concepts ids={['logistic']} className="mt-6 max-w-2xl" />
      <p className="mt-6 max-w-[68ch] text-sm text-ink-muted">
        Suggested for a real portal: show the note only after the officer has reviewed the decision, so the guess does not steer the label the model later learns from.
      </p>
    </>
  )
}
