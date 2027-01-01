import Button from './Button.jsx'
import Icon from './Icon.jsx'

export default function ErrorState({ title, body, onRetry, retrying, className = '' }) {
  return (
    <div role="alert" className={`rounded-card border border-danger/30 bg-danger-tint px-5 py-12 text-center text-danger ${className}`}>
      <Icon name="alert" className="size-7 mx-auto" />
      <h2 className="mt-3 font-semibold">{title}</h2>
      <p className="mt-1 mx-auto max-w-[52ch] text-sm">{body}</p>
      {onRetry && (
        <Button variant="secondary" loading={retrying} loadingText="Trying…" onClick={onRetry} className="mt-4">
          <Icon name="refresh" />Try again
        </Button>
      )}
    </div>
  )
}
