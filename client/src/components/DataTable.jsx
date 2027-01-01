import { PAGE_SIZE, usePaged } from '../hooks/usePaged.js'
import { cx } from './cx.js'
import Pager from './Pager.jsx'

/**
 * columns: [{ key, header, label?, sortable?, align: 'end'?, block?, render(row) }].
 * The table never scrolls sideways: in a container narrower than 36rem each row stacks into labelled lines.
 * Rows are paged; a new `resetKey` (a changed sort) returns to page one.
 * `block` cells keep the full width when stacked. A `sortable` header holds a control, so it stays visible.
 */
export default function DataTable({ columns, rows, rowKey, rowClassName, label, className, pageSize = PAGE_SIZE, resetKey }) {
  const page = usePaged(rows, pageSize, resetKey)
  const sortable = columns.some((c) => c.sortable)
  return (
    <div className={className}>
    <div className="@container rounded-card border border-rule bg-surface shadow-card">
      <table className="w-full text-sm tabular-nums break-words @max-xl:block" aria-label={label}>
        <thead className={cx('@max-xl:block', !sortable && '@max-xl:sr-only')}>
          <tr className="bg-sunk text-left text-ink-muted @max-xl:flex @max-xl:justify-end">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx('px-3 py-2.5 font-medium', c.align === 'end' && 'text-end', !c.sortable && '@max-xl:sr-only')}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-rule @max-xl:block">
          {page.rows.map((row) => (
            <tr key={rowKey(row)} className={cx('@max-xl:block @max-xl:py-2', rowClassName?.(row))}>
              {columns.map((c) => {
                const name = c.label ?? (typeof c.header === 'string' ? c.header : null)
                return (
                  <td key={c.key} className={cx('px-3 py-3 align-top @max-xl:py-1', !c.block && '@max-xl:flex @max-xl:justify-between @max-xl:gap-4', c.align === 'end' && 'text-end')}>
                    {!c.block && name && <span className="hidden @max-xl:inline shrink-0 text-start text-ink-muted" aria-hidden="true">{name}</span>}
                    <div className={cx('min-w-0', !c.block && '@max-xl:text-end')}>{c.render(row)}</div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <Pager label={label} {...page.pager} />
    </div>
  )
}
