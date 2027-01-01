export default function Checkbox({ label, disabled, ...props }) {
  return (
    <label className={`flex items-center gap-2 text-sm ${disabled ? 'text-ink-muted' : ''}`}>
      <input type="checkbox" disabled={disabled} className="size-4 accent-primary" {...props} />
      {label}
    </label>
  )
}
