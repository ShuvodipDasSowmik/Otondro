import { cx } from './cx.js'
import Icon from './Icon.jsx'

export default function IconButton({ icon, label, loading, disabled, className, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center size-9 rounded-control text-ink-muted transition-colors enabled:hover:bg-sunk enabled:hover:text-ink',
        loading ? 'cursor-progress' : 'disabled:opacity-50 disabled:cursor-not-allowed',
        className,
      )}
      {...props}
    >
      <Icon name={loading ? 'spinner' : icon} className={cx('size-5', loading && 'animate-spin')} />
    </button>
  )
}
