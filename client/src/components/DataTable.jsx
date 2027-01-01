import { cx } from './cx.js'

/** columns: [{ key, header, align: 'end'?, block?, render(row) }]. `block` cells keep the full width on a phone.. Below `sm`, each row stacks into labelled lines unless stack={false}. */
export default function DataTable({ columns, rows, rowKey, rowClassName, label, className, stack = true }) {
  return (
    <div className={cx('overflow-x-auto rounded-card border border-rule bg-surface shadow-card', className)}>
      <table className={cx('w-full text-sm tabular-nums', stack ? 'sm:min-w-[640px] max-sm:block' : 'min-w-[640px]')} aria-label={label}>
        <thead className={cx(stack && 'max-sm:sr-only')}>
          <tr className="bg-sunk text-left text-ink-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx('px-4 py-2.5 font-medium', c.align === 'end' && 'text-end')}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody className={cx('divide-y divide-rule', stack && 'max-sm:block')}>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={cx(stack && 'max-sm:block max-sm:py-2', rowClassName?.(row))}>
              {columns.map((c) => (
                <td key={c.key} className={cx('px-4 py-3 align-top', stack && 'max-sm:py-1', stack && !c.block && 'max-sm:flex max-sm:justify-between max-sm:gap-4', c.align === 'end' && 'text-end')}>
                  {stack && !c.block && typeof c.header === 'string' && <span className="sm:hidden shrink-0 text-start text-ink-muted" aria-hidden="true">{c.header}</span>}
                  {stack ? <div className={cx('min-w-0 break-words', !c.block && 'max-sm:text-end')}>{c.render(row)}</div> : c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
