import { cx } from './cx.js'
import Icon from './Icon.jsx'

const variants = {
  primary: 'bg-primary text-on-primary shadow-card enabled:hover:bg-primary-hover',
  secondary: 'bg-surface text-ink border border-rule-strong enabled:hover:bg-sunk',
  ghost: 'text-ink-muted enabled:hover:bg-sunk enabled:hover:text-ink',
  danger: 'bg-danger text-on-primary shadow-card enabled:hover:bg-danger-hover',
  'danger-quiet': 'text-danger enabled:hover:bg-danger-tint',
}
const sizes = { sm: 'h-8 px-3', md: 'h-9 px-3.5', lg: 'h-10 px-4' }

export const buttonClass = (variant = 'primary', size = 'md') =>
  cx('inline-flex items-center justify-center gap-2 rounded-control text-sm font-medium transition-colors', variants[variant], sizes[size])

export default function Button({ variant, size, loading, loadingText, disabled, className, children, type = 'button', ...props }) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(buttonClass(variant, size), loading ? 'cursor-progress' : 'disabled:opacity-50 disabled:cursor-not-allowed', className)}
      {...props}
    >
      {loading && <Icon name="spinner" className="size-4 animate-spin" />}
      {loading ? loadingText ?? children : children}
    </button>
  )
}
