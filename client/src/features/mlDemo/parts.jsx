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
