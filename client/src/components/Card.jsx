import { cx } from './cx.js'

export default function Card({ as: Tag = 'article', className, children, ...props }) {
  return <Tag className={cx('rounded-card border border-rule bg-surface shadow-card p-5', className)} {...props}>{children}</Tag>
}
