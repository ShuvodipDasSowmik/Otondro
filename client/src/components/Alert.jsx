import { cx } from './cx.js'
import Icon from './Icon.jsx'

const tones = {
  info: ['border-info/30 bg-info-tint text-info', 'info'],
  success: ['border-success/30 bg-success-tint text-success', 'check'],
  warning: ['border-warning/30 bg-warning-tint text-warning', 'clock'],
  danger: ['border-danger/30 bg-danger-tint text-danger', 'alert'],
}

export default function Alert({ tone = 'info', icon, className, children }) {
  const [classes, defaultIcon] = tones[tone]
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-card border p-4 text-sm', classes, className)}>
      <Icon name={icon ?? defaultIcon} className="size-5" />
      <p>{children}</p>
    </div>
  )
}
