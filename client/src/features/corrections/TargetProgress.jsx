import { formatCount } from '../admin/format.js'

function Bar({ value, target, what }) {
  return (
    <div>
      <p className="tabular-nums">
        <span className="font-mono font-medium">{formatCount(value)}</span> of <span className="font-mono">{formatCount(target)}</span> {what}
      </p>
      <div role="progressbar" aria-label={`${what}, against the planning target`} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(value, target)} className="mt-1.5 h-2 rounded-pill bg-sunk">
        {value > 0 && <div className="h-2 min-w-1 rounded-pill bg-primary" style={{ width: `${Math.min(100, (value / target) * 100)}%` }} />}
      </div>
    </div>
  )
}

/** Real counts against the planning targets. The server's label is shown as it is. */
export default function TargetProgress({ counts, targets }) {
  return (
    <div className="text-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <Bar value={counts.reviewed} target={targets.reviewed} what="reviewed" />
        <Bar value={counts.wrong} target={targets.wrong} what="marked wrong" />
      </div>
      <p className="mt-2 text-xs text-ink-muted">Targets are a {targets.label}.</p>
      <details className="mt-2 text-xs text-ink-muted">
        <summary className="cursor-pointer font-medium text-ink">How 738 and 185 are worked out</summary>
        <div className="mt-2 space-y-2 leading-relaxed">
          <p>
            <strong className="font-medium text-ink">Measuring how often the AI is wrong.</strong> Sample size for a proportion:{' '}
            <span className="font-mono">n = z² · p · (1 − p) / E²</span>, with z = 1.96 (95% confidence), p = 0.25 (about a quarter of
            decisions expected wrong) and E = ±0.031 (3.1 percentage points):{' '}
            <span className="font-mono">1.96² × 0.25 × 0.75 / 0.03125² ≈ 738</span> reviews, of which{' '}
            <span className="font-mono">0.25 × 738 ≈ 185</span> would be wrong. With ±5 points, 289 reviews would do.
          </p>
          <p>
            <strong className="font-medium text-ink">Training the model.</strong> Logistic regression needs about 5–10 examples of the rarer
            label per input (events per variable). The model has 36 inputs: <span className="font-mono">5 × 36 = 180</span> wrong reviews
            (close to 185), or <span className="font-mono">10 × 36 = 360</span> for the stricter rule.
          </p>
          <p>The model starts training at 20 reviews with 5 marked wrong; below that it predicts nothing.</p>
        </div>
      </details>
    </div>
  )
}
