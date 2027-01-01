import { cx } from './cx.js'
import Icon from './Icon.jsx'

const statuses = {
  frozen: ['bg-freeze-tint text-freeze', 'lock', 'Frozen'],
  temporary: ['border border-freeze text-freeze', 'clock', 'Temporary freeze'],
  released: ['bg-success-tint text-success', 'unlock', 'Released'],
  refused: ['bg-sunk text-ink', 'x', 'Refused'],
  answered: ['bg-info-tint text-info', 'message', 'Answered'],
  investigating: ['bg-ai-tint text-ai', 'sparkle', 'Investigating'],
  asking: ['bg-warning-tint text-warning', 'help', 'Asking caller'],
  urgent: ['bg-danger-tint text-danger', 'alert', 'Urgent'],
  unsure: ['bg-warning-tint text-warning', 'help', 'Unsure'],
  rejected: ['bg-danger-tint text-danger', 'x', 'Rejected by bank'],
  approved: ['bg-primary-tint text-primary', 'check', 'Approved'],
  pending: ['bg-warning-tint text-warning', 'clock', 'Pending'],
  suspended: ['bg-danger-tint text-danger', 'pause', 'Suspended'],
  none: ['bg-sunk text-ink', null, 'Not signed up'],
}

export default function StatusPill({ status, children }) {
  const [tone, icon, label] = statuses[status] ?? ['bg-sunk text-ink', null, status]
  return (
    <span className={cx('inline-flex items-center gap-1 h-6 px-2 rounded-pill text-xs font-medium whitespace-nowrap', tone)}>
      {icon && <Icon name={icon} className="size-3.5" />}
      {children ?? label}
    </span>
  )
}
