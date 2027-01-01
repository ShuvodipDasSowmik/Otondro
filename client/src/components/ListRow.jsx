import { Link } from 'react-router-dom'
import { cx } from './cx.js'
import Icon from './Icon.jsx'

/** Render inside <ul className="rounded-card border border-rule bg-surface divide-y divide-rule shadow-card">. */
export default function ListRow({ to, icon = 'file', title, meta, selected }) {
  const tint = selected && 'text-primary'
  return (
    <li>
      <Link to={to} aria-current={selected || undefined} className={cx('flex items-center gap-3 px-4 py-3 transition-colors', selected ? 'bg-primary-tint' : 'hover:bg-paper')}>
        <Icon name={icon} className={cx('size-5', selected ? 'text-primary' : 'text-ink-muted')} />
        <span className="min-w-0">
          <span className={cx('block text-sm font-medium truncate', tint)}>{title}</span>
          {meta && <span className={cx('block text-sm', tint || 'text-ink-muted')}>{meta}</span>}
        </span>
        <Icon name="chev-r" className={cx('size-4 ms-auto', tint || 'text-ink-muted')} />
      </Link>
    </li>
  )
}
