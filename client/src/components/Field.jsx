import Icon from './Icon.jsx'

/** Label, hint and error wiring shared by the form controls. */
export default function Field({ id, label, hint, error, children }) {
  const noteId = error || hint ? `${id}-note` : undefined
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1.5">{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': noteId })}
      {error ? (
        <p id={noteId} className="mt-1.5 flex items-center gap-1.5 text-sm text-danger">
          <Icon name="alert" />{error}
        </p>
      ) : hint ? (
        <p id={noteId} className="mt-1.5 text-sm text-ink-muted">{hint}</p>
      ) : null}
    </div>
  )
}

export const controlClass = (error) =>
  `w-full rounded-control border bg-surface text-base sm:text-sm placeholder:text-ink-faint transition-colors disabled:bg-sunk disabled:text-ink-muted disabled:border-rule disabled:cursor-not-allowed ${
    error ? 'border-danger' : 'border-rule-strong enabled:hover:border-ink-faint focus-visible:border-focus'
  }`
