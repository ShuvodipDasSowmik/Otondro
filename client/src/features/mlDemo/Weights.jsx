import { cx } from '../../components/cx.js'

/** Diverging bars around zero. rows: [key, weight, words]. The words and the signed number carry the meaning. */
export default function Weights({ rows }) {
  const largest = Math.max(...rows.map(([, w]) => Math.abs(w))) || 1
  return (
    <figure>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm bg-freeze" />Left: officers tend to agree</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-sm bg-warning" />Right: officers tend to say wrong</span>
      </figcaption>
      <ul className="mt-3 text-sm">
        {rows.map(([key, w, words]) => (
          <li key={key} className="grid items-center gap-x-4 gap-y-1 border-t border-rule py-2 hover:bg-sunk sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3.5rem]">
            <span className="min-w-0 break-words max-sm:col-span-2">{words}</span>
            <span aria-hidden="true" className="relative h-3 max-sm:col-start-1">
              <span className="absolute -inset-y-1 start-1/2 w-px bg-rule-strong" />
              <span
                className={cx('absolute h-3', w > 0 ? 'start-1/2 rounded-e-[4px] bg-warning' : 'end-1/2 rounded-s-[4px] bg-freeze')}
                style={{ width: `${(Math.abs(w) / largest) * 50}%` }}
              />
            </span>
            <span className="text-end font-mono tabular-nums">{w > 0 ? '+' : '−'}{Math.abs(w).toFixed(2)}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

