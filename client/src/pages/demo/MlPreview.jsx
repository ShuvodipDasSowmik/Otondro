import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Button, { buttonClass } from '../../components/Button.jsx'
import Icon from '../../components/Icon.jsx'
import { MathDialog } from '../../features/mlDemo/Concept.jsx'
import { MlContext } from '../../features/mlDemo/context.js'
import { STAGES } from '../../features/mlDemo/stages.js'
import StepTabs from '../../features/mlDemo/StepTabs.jsx'
import StepData from '../../features/mlDemo/StepData.jsx'
import StepModel from '../../features/mlDemo/StepModel.jsx'
import StepPlug from '../../features/mlDemo/StepPlug.jsx'
import StepReadiness from '../../features/mlDemo/StepReadiness.jsx'
import StepShadow from '../../features/mlDemo/StepShadow.jsx'
import StepWorkflow from '../../features/mlDemo/StepWorkflow.jsx'

/** A walkthrough of the "phase 3 shadow model" idea, on invented data only. No API calls: nothing here is real. */
const steps = [
  { id: 'workflow', label: 'Workflow', View: StepWorkflow },
  { id: 'data', label: '1. Training data', View: StepData },
  { id: 'model', label: '2. The model', View: StepModel },
  { id: 'case', label: '3. In a case', View: StepShadow },
  { id: 'readiness', label: '4. Readiness', View: StepReadiness },
  { id: 'plug', label: '5. Plug-in', View: StepPlug },
]

export default function MlPreview() {
  const [params, setParams] = useSearchParams()
  const found = steps.findIndex((s) => s.id === params.get('step'))
  const index = Math.max(0, found)
  const { id, label, View } = steps[index]
  const tabs = useRef(null)
  const asked = Number(params.get('stage'))
  const stage = STAGES.some((s) => s.n === asked) ? asked : null
  const [math, setMath] = useState(null)
  const go = (next, at = stage) => setParams({ step: next, ...(at && { stage: at }) }, { replace: true })

  useEffect(() => {
    const before = document.title
    document.title = 'ML preview: sample illustration · Golden Hour'
    return () => { document.title = before }
  }, [])

  function move(next) {
    go(steps[next].id)
    tabs.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <MlContext value={{ stage, openMath: setMath }}>
      <div className="mx-auto w-full max-w-7xl">
        <div role="note" className="sticky top-0 z-20 -mx-4 flex gap-2 border-y border-warning/30 bg-warning-tint px-4 py-2 text-sm text-warning sm:mx-0 sm:rounded-card sm:border-x">
          <Icon name="alert" className="mt-0.5 size-4" />
          <p><strong className="font-semibold">Illustration with sample data.</strong> Not results from real runs. No model has been trained on real reviews.</p>
        </div>
        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight text-balance">ML preview: sample illustration</h1>
        <p className="mt-2 max-w-[65ch] text-ink-muted">
          How Golden Hour could look if officer corrections trained a shadow model: it would log predictions and never change a decision.
        </p>
        <Link to="reviews" relative="path" className={`mt-3 ${buttonClass('secondary')}`}>Try it on synthetic reviews<Icon name="arrow-r" /></Link>
        <div ref={tabs} className="mt-5 scroll-mt-16">
          <StepTabs tabs={steps} value={id} onChange={(next) => go(next)} marked={stage ? STAGES[stage - 1].steps : []} />
        </div>
        <div role="tabpanel" aria-label={label} className="mt-6">
          <View steps={steps} onStage={(n) => go(id, n)} onOpen={(next) => move(steps.findIndex((s) => s.id === next))} />
        </div>
        <nav aria-label="Walkthrough" className="mt-8 flex items-center justify-between gap-3 border-t border-rule pt-4">
          <Button variant="secondary" disabled={index === 0} onClick={() => move(index - 1)}><Icon name="arrow-l" />Back</Button>
          <p className="text-sm tabular-nums text-ink-muted">{index ? `Step ${index} of ${steps.length - 1}` : 'Overview'}</p>
          <Button disabled={index === steps.length - 1} onClick={() => move(index + 1)}>Next<Icon name="arrow-r" /></Button>
        </nav>
        <MathDialog id={math} onClose={() => setMath(null)} />
      </div>
    </MlContext>
  )
}
