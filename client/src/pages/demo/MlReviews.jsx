import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Button, { buttonClass } from '../../components/Button.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import TargetProgress from '../../features/corrections/TargetProgress.jsx'
import DemoResults from '../../features/mlDemo/DemoResults.jsx'
import LearningCurve, { CurveTable } from '../../features/mlDemo/LearningCurve.jsx'
import { panel, percent } from '../../features/mlDemo/parts.jsx'
import ReviewPanel from '../../features/mlDemo/ReviewPanel.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { adminReviewSummary, adminShadowModel, runMlDemo } from '../../lib/api.js'

const TARGETS = { reviewed: 738, wrong: 185, label: 'planning estimate, not a guarantee' }

/** The real counts, read only, so the synthetic figures are never mistaken for them. */
function RealDistance() {
  const { data, error, loading, reload } = useAsync(adminReviewSummary)
  return (
    <section aria-label="How far the real reviews are" className={panel}>
      <h2 className="font-semibold">Real reviews so far</h2>
      {data ? (
        <>
          <div className="mt-2 [&_.grid]:grid-cols-1"><TargetProgress counts={{ reviewed: data.totals.correct + data.totals.wrong, wrong: data.totals.wrong }} targets={data.targets} /></div>
          <p className="mt-2 text-sm">
            Still needed: <span className="font-mono">{Math.max(0, data.targets.reviewed - data.totals.correct - data.totals.wrong)}</span> reviews,{' '}
            <span className="font-mono">{Math.max(0, data.targets.wrong - data.totals.wrong)}</span> of them marked wrong.
          </p>
        </>
      ) : error ? (
        <p className="mt-2 text-sm text-ink-muted">Real counts are not available right now. <button type="button" onClick={reload} disabled={loading} className="rounded-control font-medium text-primary underline underline-offset-4">Try again</button></p>
      ) : <p className="mt-2 text-sm text-ink-muted">Loading real counts…</p>}
    </section>
  )
}

function Complexity({ data }) {
  if (!data) {
    return (
      <section aria-label="Sample complexity" className={panel}>
        <h2 className="font-semibold">How many reviews are needed</h2>
        <p className="mt-2 text-sm text-ink-muted">
          Planning target: {TARGETS.reviewed} reviewed, {TARGETS.wrong} marked wrong. Load the synthetic reviews to see how the model improves as it gets more of them.
        </p>
      </section>
    )
  }
  const { learningCurve: curve, reviewsNeeded: need } = data
  const losses = curve.filter((c) => c.trained).flatMap((c) => [c.model.logLoss, c.baseline.logLoss])
  const accuracies = curve.filter((c) => c.trained).flatMap((c) => [c.model.accuracy, c.baseline.accuracy])
  const floor = (v, step) => Math.floor(v / step) * step
  const ceil = (v, step) => Math.ceil(v / step) * step
  return (
    <section aria-label="Sample complexity" className={panel}>
      <h2 className="font-semibold">How many reviews are needed <span className="font-normal text-ink-muted">(synthetic)</span></h2>
      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-ink-muted">Stays ahead of “always correct” from</dt>
          <dd className="font-mono text-xl font-medium">{need.beatsBaseline ? `${need.beatsBaseline} reviews` : 'not reached'}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">Levels off at</dt>
          <dd className="font-mono text-xl font-medium">{need.plateau ? `${need.plateau} reviews` : 'not yet'}</dd>
          {!need.plateau && <dd className="text-xs text-ink-muted">Still improving at {curve.at(-1).n}.</dd>}
        </div>
      </dl>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-rule pt-3 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-5 bg-ai" />Model</span>
        <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="w-5 border-t-2 border-dashed border-ink-muted" />No model</span>
        {need.beatsBaseline && <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-3 w-0.5 bg-primary" />Ahead from here</span>}
      </p>
      <LearningCurve title="Accuracy (higher is better)" curve={curve} pick={(s) => s.accuracy} format={percent} domain={[floor(Math.min(...accuracies), 0.05), ceil(Math.max(...accuracies), 0.05)]} marker={need.beatsBaseline} />
      <LearningCurve title="Log-loss (lower is better)" curve={curve} pick={(s) => s.logLoss} format={(v) => v.toFixed(2)} domain={[floor(Math.min(...losses), 0.1), ceil(Math.max(...losses), 0.1)]} marker={need.beatsBaseline} />
      <CurveTable curve={curve} />
      <p className="mt-3 text-xs text-ink-muted">These numbers come from a rule we invented for the synthetic labels. They do not show that real cases need fewer than the {TARGETS.reviewed} planned.</p>
    </section>
  )
}

export default function MlReviews() {
  const [run, setRun] = useState({ data: null, error: null, loading: false })
  const { data, error, loading } = run

  useEffect(() => {
    const before = document.title
    document.title = 'Synthetic reviews: illustration · Golden Hour'
    return () => { document.title = before }
  }, [])

  const [shadow, setShadow] = useState(null)

  async function load() {
    setRun((r) => ({ ...r, error: null, loading: true }))
    try {
      const data = await runMlDemo()
      setRun({ data, error: null, loading: false })
      adminShadowModel().then(setShadow).catch(() => setShadow(null))
    } catch (e) {
      setRun((r) => ({ ...r, error: e, loading: false }))
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div role="note" className="sticky top-0 z-20 -mx-4 flex gap-2 border-y border-warning/30 bg-warning-tint px-4 py-2 text-sm text-warning sm:mx-0 sm:rounded-card sm:border-x">
        <Icon name="alert" className="mt-0.5 size-4" />
        <p><strong className="font-semibold">Synthetic reviews, in memory only.</strong> Not real officer reviews. The model trained on them is saved as the shadow model, marked "trained on synthetic reviews". It only logs predictions and never changes a decision.</p>
      </div>
      <div className="mt-5 flex flex-wrap items-start gap-3">
        <div className="me-auto min-w-0">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Decision reviews: synthetic</h1>
          <p className="mt-2 text-ink-muted">The review screen as it could look with enough labels. Not reviewed is never counted as correct.</p>
        </div>
        <Link to=".." relative="path" className={buttonClass('ghost')}><Icon name="arrow-l" />ML preview</Link>
        <Button loading={loading} loadingText="Training…" onClick={load}><Icon name="sparkle" />Load synthetic reviews and train</Button>
      </div>
      <p role="status" className={loading ? 'mt-3 text-sm text-ink-muted' : 'sr-only'}>
        {loading ? 'Making synthetic reviews and training the model. This takes a few seconds.' : data ? 'Synthetic reviews loaded and model trained.' : ''}
      </p>
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          {error && <ErrorState className="mb-5" title="Couldn't train on the synthetic reviews" body={error.message} onRetry={load} retrying={loading} />}
          {data ? (
            <>
              {data.stored && (
                <section aria-label="Shadow model in use" className="mb-5 rounded-card border border-ai/30 bg-ai-tint p-4 text-sm">
                  <p className="font-medium text-ai">Saved as the shadow model in use</p>
                  <p className="mt-1 text-ink-muted">
                    Model <span className="font-mono">{data.stored.modelId.slice(0, 8)}</span>, trained on synthetic reviews
                    {data.stored.trainedAt && <> · {new Date(data.stored.trainedAt).toLocaleString('en-GB')}</>}.
                    {shadow && <> Shadow logging is <strong className="font-semibold">{shadow.enabled ? 'on' : 'off'}</strong>
                      {shadow.enabled ? `: ${shadow.recentPredictions?.length ?? 0} recent predictions on real decisions.` : ' (set SHADOW_MODEL=on to log predictions).'}</>}
                  </p>
                </section>
              )}
              <ReviewPanel totals={data.reviews.totals} banks={data.reviews.byBank} targets={TARGETS} />
              <DemoResults data={data} />
            </>
          ) : loading ? <Skeleton /> : !error && (
            <EmptyState icon="inbox" title="No synthetic reviews loaded" body="The button makes 738 reviews, trains the real model code on them and tests it on 1,000 new ones." />
          )}
        </div>
        <aside aria-label="Sample complexity and distance" className="min-w-0 space-y-4">
          <Complexity data={data} />
          <RealDistance />
        </aside>
      </div>
    </div>
  )
}
