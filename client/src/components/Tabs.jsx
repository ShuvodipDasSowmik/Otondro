import { cx } from './cx.js'

/** tabs: [{ id, label }] */
export default function Tabs({ tabs, value, onChange, label }) {
  function onKeyDown(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    const next = (tabs.findIndex((t) => t.id === value) + step + tabs.length) % tabs.length
    onChange(tabs[next].id)
    e.currentTarget.children[next].focus()
  }
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 border-b border-rule text-sm overflow-x-auto">
      {tabs.map((t) => {
        const selected = t.id === value
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cx(
              'relative h-10 px-3 whitespace-nowrap rounded-t-control focus-visible:-outline-offset-2',
              selected ? 'font-medium text-ink after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:bg-primary' : 'text-ink-muted hover:text-ink hover:bg-sunk',
            )}
          >
            {t.label}
          </button>
        )
      })}
    </div>
  )
}
