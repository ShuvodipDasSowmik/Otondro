import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import Button from '../../components/Button.jsx'
import Icon from '../../components/Icon.jsx'
import Tabs from '../../components/Tabs.jsx'
import StepData from '../../features/mlDemo/StepData.jsx'
import StepModel from '../../features/mlDemo/StepModel.jsx'
import StepPlug from '../../features/mlDemo/StepPlug.jsx'
import StepReadiness from '../../features/mlDemo/StepReadiness.jsx'
import StepShadow from '../../features/mlDemo/StepShadow.jsx'

/** A walkthrough of the "phase 3 shadow model" idea, on invented data only. No API calls: nothing here is real. */
const steps = [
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
  const go = (next) => setParams({ step: next }, { replace: true })

  useEffect(() => {
    const before = document.title
    document.title = 'ML preview: sample illustration · Golden Hour'
    return () => { document.title = before }
  }, [])

  // On a phone the tab strip scrolls sideways; keep the current step in sight.
  useEffect(() => {
    tabs.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [id])

  function move(next) {
    go(steps[next].id)
    tabs.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <>
      <div role="note" className="sticky top-0 z-20 -mx-4 flex gap-2 border-y border-warning/30 bg-warning-tint px-4 py-2 text-sm text-warning sm:mx-0 sm:rounded-card sm:border-x">
        <Icon name="alert" className="mt-0.5 size-4" />
        <p><strong className="font-semibold">Illustration with sample data.</strong> Not results from real runs. No model has been trained.</p>
      </div>
      <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight text-balance">ML preview: sample illustration</h1>
      <p className="mt-2 max-w-[65ch] text-ink-muted">
        How Golden Hour could look if officer corrections trained a shadow model: it would log predictions and never change a decision.
      </p>
      <div ref={tabs} className="mt-5 scroll-mt-16">
        <Tabs label="Walkthrough steps" tabs={steps} value={id} onChange={go} />
      </div>
      <div role="tabpanel" aria-label={label} className="mt-6">
        <View />
      </div>
      <nav aria-label="Walkthrough" className="mt-8 flex items-center justify-between gap-3 border-t border-rule pt-4">
        <Button variant="secondary" disabled={index === 0} onClick={() => move(index - 1)}><Icon name="arrow-l" />Back</Button>
        <p className="text-sm tabular-nums text-ink-muted">Step {index + 1} of {steps.length}</p>
        <Button disabled={index === steps.length - 1} onClick={() => move(index + 1)}>Next<Icon name="arrow-r" /></Button>
      </nav>
    </>
  )
}
