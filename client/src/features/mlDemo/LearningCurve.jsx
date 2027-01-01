import { percent } from './parts.jsx'

/** One measure against training size, one axis. Sizes are evenly spaced, not to scale, and the labels say which. */
export default function LearningCurve({ title, curve, pick, format, domain, marker }) {
  const [low, high] = domain
  const x = (i) => ((i + 0.5) / curve.length) * 100
  const y = (v) => 100 - ((Math.min(high, Math.max(low, v)) - low) / (high - low)) * 100
  const points = (key) => curve.flatMap((c, i) => (c.trained ? [[x(i), y(pick(c[key])), c]] : []))
  const line = (key) => points(key).map(([px, py]) => `${px},${py}`).join(' ')
  const at = curve.findIndex((c) => c.n === marker)
  const ticks = [high, (high + low) / 2, low]
  return (
    <figure className="mt-4">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      <div className="mt-3 flex gap-2" aria-hidden="true">
        <div className="relative h-32 w-9 shrink-0 font-mono text-xs text-ink-muted">
          {ticks.map((v) => <span key={v} className="absolute end-0 -translate-y-1/2" style={{ top: `${y(v)}%` }}>{format(v)}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-32">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible fill-none">
              {ticks.map((v) => <line key={v} x1="0" x2="100" y1={y(v)} y2={y(v)} className="stroke-rule" vectorEffect="non-scaling-stroke" />)}
              {at >= 0 && <line x1={x(at)} x2={x(at)} y1="0" y2="100" className="stroke-primary" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
              <polyline points={line('baseline')} className="stroke-ink-muted" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
              <polyline points={line('model')} className="stroke-ai" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </svg>
            {points('model').map(([px, py, c]) => (
              <span key={c.n} title={`${c.n} reviews: ${format(pick(c.model))}`} className="absolute size-2.5 -translate-1/2 rounded-pill bg-ai ring-2 ring-surface" style={{ left: `${px}%`, top: `${py}%` }} />
            ))}
          </div>
          <div className="mt-1 grid font-mono text-xs text-ink-muted" style={{ gridTemplateColumns: `repeat(${curve.length}, 1fr)` }}>
            {curve.map((c) => <span key={c.n} className="text-center">{c.n}</span>)}
          </div>
          <p className="text-center text-xs text-ink-muted">Reviews used for training</p>
        </div>
      </div>
    </figure>
  )
}

export function CurveTable({ curve }) {
  const cell = (s) => (s ? `${percent(s.accuracy)} / ${s.logLoss.toFixed(2)}` : 'too few')
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer rounded-control text-primary">Figures as a table (accuracy / log-loss)</summary>
      <table className="mt-2 w-full tabular-nums">
        <thead>
          <tr className="text-ink-muted"><th scope="col" className="text-start font-medium">Reviews</th><th scope="col" className="text-end font-medium">Model</th><th scope="col" className="text-end font-medium">No model</th></tr>
        </thead>
        <tbody className="font-mono text-xs">
          {curve.map((c) => (
            <tr key={c.n} className="border-t border-rule"><th scope="row" className="py-1 text-start font-normal">{c.n}</th><td className="text-end">{cell(c.model)}</td><td className="text-end">{cell(c.baseline)}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}
