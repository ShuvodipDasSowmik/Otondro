import { cx } from './cx.js'

/** columns: [{ key, header, align: 'end'?, render(row) }] */
export default function DataTable({ columns, rows, rowKey, rowClassName, label, className }) {
  return (
    <div className={cx('overflow-x-auto rounded-card border border-rule bg-surface shadow-card', className)}>
      <table className="w-full min-w-[640px] text-sm" aria-label={label}>
        <thead>
          <tr className="bg-sunk text-left text-ink-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx('px-4 py-2.5 font-medium', c.align === 'end' && 'text-end')}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {rows.map((row) => (
            <tr key={rowKey(row)} className={rowClassName?.(row)}>
              {columns.map((c) => (
                <td key={c.key} className={cx('px-4 py-3', c.align === 'end' && 'text-end tabular-nums')}>{c.render(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
