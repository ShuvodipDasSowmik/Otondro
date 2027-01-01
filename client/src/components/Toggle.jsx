export default function Toggle({ label, checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group flex items-center gap-3 text-sm disabled:text-ink-muted disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <span className="relative inline-flex h-6 w-10 rounded-pill bg-sunk border border-rule-strong transition-colors group-aria-checked:bg-primary group-aria-checked:border-primary">
        <span className="absolute top-0.5 start-0.5 size-[18px] rounded-pill bg-surface shadow-card transition-transform group-aria-checked:translate-x-4" />
      </span>
      {label}
    </button>
  )
}
