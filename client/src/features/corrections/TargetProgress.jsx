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
    </div>
  )
}
