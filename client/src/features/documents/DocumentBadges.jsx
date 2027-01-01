import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'

const statuses = {
  current: ['bg-success-tint text-success', 'Current'],
  replaced: ['bg-sunk text-ink', 'Replaced'],
  withdrawn: ['bg-danger-tint text-danger', 'Withdrawn'],
  off_topic: ['bg-sunk text-ink-muted', 'Off-topic'],
  unprepared: ['bg-warning-tint text-warning', 'Not prepared'],
}

const pill = 'inline-flex items-center gap-1 h-6 px-2 rounded-pill text-xs font-medium whitespace-nowrap'

export function DocumentStatus({ status }) {
  const [tone, label] = statuses[status] ?? ['bg-sunk text-ink', status]
  return <span className={cx(pill, tone)}>{label}</span>
}

export function FraudMarker() {
  return (
    <span className={cx(pill, 'border border-rule-strong text-ink')}>
      <Icon name="shield" className="size-3.5" />Fraud rules
    </span>
  )
}
