import Icon from './Icon.jsx'

export default function EmptyState({ title, body, icon = 'inbox', className = '' }) {
  return (
    <div className={`rounded-card border border-dashed border-rule-strong bg-surface px-5 py-12 text-center ${className}`}>
      <Icon name={icon} className="size-7 mx-auto text-ink-muted" />
      <h2 className="mt-3 font-semibold">{title}</h2>
      {body && <p className="mt-1 mx-auto max-w-[52ch] text-sm text-ink-muted">{body}</p>}
    </div>
  )
}
