import { cx } from '../../components/cx.js'

/** A copy of the shared tabs that wraps instead of scrolling. `marked` tabs show the chosen workflow stage. */
export default function StepTabs({ tabs, value, onChange, marked }) {
  function onKeyDown(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    const next = (tabs.findIndex((t) => t.id === value) + step + tabs.length) % tabs.length
    onChange(tabs[next].id)
    e.currentTarget.children[next].focus()
  }
  return (
    <div role="tablist" aria-label="Walkthrough steps" onKeyDown={onKeyDown} className="grid grid-cols-2 gap-1 rounded-card bg-sunk p-1 text-sm sm:flex sm:flex-wrap">
      {tabs.map((t) => {
        const selected = t.id === value
        return (
          <button key={t.id} type="button" role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} onClick={() => onChange(t.id)} className={cx('inline-flex min-h-9 items-center justify-center gap-1.5 rounded-control px-3', selected ? 'bg-surface font-medium text-ink shadow-card' : 'text-ink-muted hover:text-ink')}>
            {t.label}
            {marked.includes(t.id) && <><span aria-hidden="true" className="size-1.5 rounded-pill bg-primary" /><span className="sr-only">(shows the chosen stage)</span></>}
          </button>
        )
      })}
    </div>
  )
}
