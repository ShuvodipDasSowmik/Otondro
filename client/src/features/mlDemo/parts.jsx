import { cx } from '../../components/cx.js'

export const panel = 'rounded-card border border-rule bg-surface p-4 shadow-card sm:p-5'

export function StepHeader({ title, children }) {
  return (
    <div className="mb-5">
      <h2 className="font-display text-xl font-semibold text-balance">{title}</h2>
      <p className="mt-1 max-w-[68ch] text-ink-muted">{children}</p>
    </div>
  )
}

/** Two or three exclusive choices, in the same look as the case timeline's filter. */
export function Segmented({ label, options, value, onChange, className }) {
  return (
    <div role="group" aria-label={label} className={cx('inline-flex flex-wrap gap-1 rounded-control bg-sunk p-1 text-sm', className)}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className="rounded-control px-3 py-1 text-ink-muted aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-card">
          {text}
        </button>
      ))}
    </div>
  )
}

export const percent = (share) => `${Math.round(share * 100)}%`

/** A table that always fits its column: headers and cells wrap, nothing scrolls. */
export function MiniTable({ label, columns, rows }) {
  return (
    <table aria-label={label} className="w-full table-fixed rounded-card border border-rule bg-surface text-sm tabular-nums">
      <thead>
        <tr className="bg-sunk text-ink-muted">
          {columns.map(([header], i) => <th key={header} scope="col" className={cx('px-3 py-2 align-bottom font-medium', i ? 'text-end' : 'text-start')}>{header}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-rule">
        {rows.map((row) => (
          <tr key={row[0]}>
            {columns.map(([header, cell], i) => <td key={header} className={cx('px-3 py-2', i && 'text-end')}>{cell(row)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
