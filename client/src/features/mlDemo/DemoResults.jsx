import { formatCount } from '../admin/format.js'
import { panel, percent } from './parts.jsx'
import Weights from './Weights.jsx'

/** What the trained model does on reviews and decisions it has not seen. */
export default function DemoResults({ data }) {
  const { heldOut, model, examples, reviews, reviewsNeeded } = data
  const { baseline } = heldOut
  const rows = [
    ['Decisions guessed correctly', percent(baseline.accuracy), percent(heldOut.accuracy)],
    ['Wrong decisions flagged', `0 of ${heldOut.wrong}`, `${heldOut.caught} of ${heldOut.wrong}`],
    ['Flags that were false alarms', 'no flags', `${heldOut.flagged - heldOut.caught} of ${heldOut.flagged}`],
    ['Log-loss (lower is better)', baseline.logLoss.toFixed(3), heldOut.logLoss.toFixed(3)],
    ['Brier score (lower is better)', baseline.brier.toFixed(3), heldOut.brier.toFixed(3)],
  ]
  return (
    <>
      <h2 className="mt-8 font-display text-xl font-semibold">Before and after, on {formatCount(heldOut.n)} new synthetic reviews</h2>
      <p className="mt-1 max-w-[68ch] text-sm text-ink-muted">
        Neither side saw these in training. “Before” is no model: call every decision correct. Trained on {formatCount(reviews.total)} reviews, the model is{' '}
        {((heldOut.accuracy - baseline.accuracy) * 100).toFixed(1)} points more accurate
        {reviewsNeeded.beatsBaseline ? `, and stays ahead from ${reviewsNeeded.beatsBaseline} reviews upward in this synthetic set.` : '. It is not clearly ahead at any size tried.'}
      </p>
      <table aria-label="Without and with the model" className="mt-3 w-full rounded-card border border-rule bg-surface text-sm tabular-nums">
        <thead>
          <tr className="bg-sunk text-ink-muted">
            <th scope="col" className="px-3 py-2 text-start font-medium">Measure</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">Before</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">With model</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {rows.map(([name, before, after]) => (
            <tr key={name}><th scope="row" className="px-3 py-2 text-start font-normal">{name}</th><td className="px-3 py-2 text-end font-mono">{before}</td><td className="px-3 py-2 text-end font-mono font-medium">{after}</td></tr>
          ))}
        </tbody>
      </table>

      <h2 className="mt-8 font-display text-xl font-semibold">Predictions on new decisions</h2>
      <p className="mt-1 max-w-[68ch] text-sm text-ink-muted">One set of weights serves freezes and releases, so a sign that should point the other way for a release is not learned separately. Read release predictions with care.</p>
      <ul className="mt-3 divide-y divide-rule rounded-card border border-rule bg-surface text-sm">
        {examples.map((e) => (
          <li key={e.label} className="p-3">
            <p className="flex flex-wrap items-baseline justify-between gap-x-4">
              <span className="font-medium">{e.label}</span>
              <span><span className="font-mono font-medium">{percent(e.probability)}</span> chance of “wrong”</span>
            </p>
            <p className="mt-1 text-ink-muted">{e.explanation.map((x) => x.plain).join('; ')}.</p>
          </li>
        ))}
      </ul>

      <h2 className="mt-8 font-display text-xl font-semibold">What the model learned</h2>
      <section aria-label="Largest weights" className={`mt-3 ${panel}`}>
        <Weights rows={model.topWeights.map((w) => [w.feature, w.weight, w.plain])} />
        <p className="mt-3 text-xs text-ink-muted">
          {model.stats.n} reviews, {model.stats.wrong} marked wrong. {model.stats.evaluation.method} accuracy on the training reviews {percent(model.stats.evaluation.accuracy)}, always answering “right” {percent(model.stats.baseline.accuracy)}.
        </p>
      </section>
    </>
  )
}
