import { useEffect, useRef, useState } from 'react'
import { cx } from '../../components/cx.js'
import DataTable from '../../components/DataTable.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Icon from '../../components/Icon.jsx'
import { formatTaka, issuerName } from '../documents/format.js'
import { cityTime } from './format.js'
import { isEnded, isHeld } from './freezes.jsx'
import { layoutTrail } from './moneyLayout.js'

const W = 192
const H = 184
const GAP_X = 144 // wider than a transfer label, so the thread shows on both sides of it
const GAP_Y = 32
const GAP_DOWN = 104 // room for a label between two rows when the trail runs downwards
const PAD = 20
const tags = { BCB: 'bg-bank-bcb', DOEL: 'bg-bank-doel', NEON: 'bg-bank-neon', OHB: 'bg-bank-ohb', SKY: 'bg-bank-sky' }

const accountName = (n) => (n.cash ? 'Cash' : n.id.startsWith('?') ? 'Account not visible' : n.id)
const bankName = (n) => (n.cash ? 'Cashed out' : issuerName(n.bankId) ?? 'Unconnected bank')

// The stamp says what is true now: the trail remembers a freeze that may since have ended or be temporary.
function holding(node, freezes) {
  const all = node.frozen ? freezes.filter((f) => f.accountId === node.id) : []
  const held = all.filter(isHeld)
  const temporary = held.length > 0 && held.every((f) => f.kind === 'TEMPORARY')
  return {
    amount: held.reduce((sum, f) => sum + f.amount, 0),
    temporary,
    ends: temporary ? cityTime(held.map((f) => f.expiresCityAt).filter(Boolean).sort()[0]) : null,
    over: all.length > 0 && all.every(isEnded),
  }
}

function AccountCard({ node, freezes, bankId, className, style }) {
  const held = holding(node, freezes)
  const label = node.cash ? 'Left the banks' : node.victim ? 'Sent by the victim' : 'Still here on this trail'
  const amount = node.cash ? node.received : node.victim ? node.sent : node.remaining
  return (
    <li
      style={style}
      className={cx(
        'rounded-card border px-3 pt-3 pb-2 text-sm shadow-stamp break-words',
        node.cash ? 'border-danger bg-danger-tint' : node.limited ? 'border-dashed border-rule-strong bg-sunk' : node.frozen ? 'border-freeze bg-surface' : 'border-rule-strong bg-surface',
        className,
      )}
    >
      <p className="flex items-center gap-1.5 border-b border-rule pb-1 font-medium">
        <span aria-hidden="true" className={cx('size-2.5 shrink-0 rounded-pill', tags[node.bankId] ?? 'bg-ink-faint')} />
        <span className="truncate">{bankName(node)}</span>
        {node.bankId === bankId && !node.cash && <span className="ms-auto shrink-0 text-xs text-primary">your bank</span>}
      </p>
      {!node.cash && (
        <p className="mt-1 font-mono">
          {(node.id.includes('•') || node.id.startsWith('?')) && <Icon name="eye-off" className="me-1 inline size-4 text-ink-muted" />}
          {accountName(node)}
        </p>
      )}
      <p className="mt-1 text-xs text-ink-muted">{label}</p>
      <p className={cx('font-mono text-base font-medium tabular-nums', node.cash && 'text-danger')}>{formatTaka(amount)}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {node.frozen && !held.over && (
          <span className={cx('inline-flex -rotate-2 items-center gap-1 rounded-control border-2 border-freeze px-1.5 font-display text-sm font-bold uppercase tracking-wide text-freeze', held.temporary && 'border-dashed')}>
            <Icon name={held.temporary ? 'hourglass' : 'lock'} className="size-3" />{held.temporary ? 'Temporary' : 'Frozen'}
          </span>
        )}
        {held.over && <span className="inline-flex items-center gap-1 font-medium text-ink-muted"><Icon name="unlock" className="size-3.5" />Freeze ended</span>}
        {held.amount > 0 && <span className="font-mono tabular-nums text-freeze">{formatTaka(held.amount)}{held.ends && ` · ends ${held.ends}`}</span>}
        {node.victim && <span className="text-ink-muted">Victim’s account</span>}
        {node.limited && <span className="font-medium text-warning">Limited view</span>}
        {node.otherCases > 0 && (
          <span className="inline-flex items-center gap-1"><Icon name="link" className="size-3.5" />In {node.otherCases} other {node.otherCases === 1 ? 'case' : 'cases'}</span>
        )}
      </div>
      <p className="sr-only">
        {node.in.flatMap((l) => l.hops.map((h) => `Received ${formatTaka(h.amount)} from ${accountName(l.from)}, transfer ${h.ref}. `))}
      </p>
    </li>
  )
}

function Pin({ x, y }) {
  return (
    <g>
      <circle cx={x + 1} cy={y + 2} r="5" className="fill-ink/25" />
      <circle cx={x} cy={y} r="5" className="fill-thread" />
      <circle cx={x - 1.5} cy={y - 1.5} r="1.5" className="fill-surface/70" />
    </g>
  )
}

// Shrinks a board to its container, but never so far that the cards get hard to read.
const MIN_SCALE = 0.8

function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** Columns run left to right; `down` turns them into rows, so a long trail grows the page instead of the board. */
function place(layout, down) {
  const across = Math.max(...layout.columns.map((c) => c.length))
  const deep = layout.columns.length
  // Money that came back to an earlier account runs in its own lane beside the cards.
  const lane = layout.links.some((l) => l.back) ? (down ? 136 : 56) : 0
  const width = down ? PAD * 2 + across * W + (across - 1) * GAP_Y + lane : PAD * 2 + deep * W + (deep - 1) * GAP_X
  const height = down ? PAD * 2 + deep * H + (deep - 1) * GAP_DOWN : PAD * 2 + across * H + (across - 1) * GAP_Y + lane
  const at = new Map(layout.nodes.map((n) => {
    // Shorter columns sit in the middle, so a straight trail reads as one line.
    const spare = (across - layout.columns[n.depth].length) / 2 + n.row
    return [n.id, down
      ? { x: PAD + spare * (W + GAP_Y), y: PAD + n.depth * (H + GAP_DOWN) }
      : { x: PAD + n.depth * (W + GAP_X), y: PAD + spare * (H + GAP_Y) }]
  }))
  return { at, width, height }
}

function route(layout, { at, width, height }, down) {
  const forward = (list) => list.filter((l) => !l.back)
  const share = (size, list, link) => (size * (list.indexOf(link) + 1)) / (list.length + 1)
  return layout.links.map((link) => {
    const from = at.get(link.from.id)
    const to = at.get(link.to.id)
    if (link.back) {
      if (down) {
        // From the side of one card to the side of the other, out into the lane.
        const x1 = from.x + W
        const x2 = to.x + W
        const y1 = from.y + H / 2
        const y2 = to.y + H / 2 + 12
        const dip = width - 8
        return { link, x1, y1, x2, y2, labelX: width - 64, labelY: (y1 + y2) / 2, d: `M ${x1} ${y1} C ${dip} ${y1}, ${dip} ${y2}, ${x2} ${y2}` }
      }
      // From the foot of one card to the foot of the other, dipping into the lane.
      const x1 = from.x + W / 2
      const x2 = to.x + W / 2 + 12
      const y1 = from.y + H
      const y2 = to.y + H
      const dip = height + 8
      return { link, x1, y1, x2, y2, labelX: (x1 + x2) / 2, labelY: (y1 + y2) / 8 + dip * 0.75, d: `M ${x1} ${y1} C ${x1} ${dip}, ${x2} ${dip}, ${x2} ${y2}` }
    }
    if (down) {
      const x1 = from.x + share(W, forward(link.from.out), link)
      const y1 = from.y + H
      const x2 = to.x + share(W, forward(link.to.in), link)
      const y2 = to.y
      const labelY = y2 - GAP_DOWN / 2
      return { link, x1, y1, x2, y2, labelX: x2, labelY, d: `M ${x1} ${y1} C ${x1} ${y1 + 48}, ${x2} ${y2 - 48}, ${x2} ${y2}` }
    }
    const x1 = from.x + W
    const x2 = to.x
    const y1 = from.y + share(H, forward(link.from.out), link)
    const y2 = to.y + share(H, forward(link.to.in), link)
    const sag = 20
    const bend = Math.max(Math.abs(x2 - x1) * 0.4, 48)
    // The label sits in the last gap before the account the money reached.
    const labelX = x2 > x1 ? x2 - GAP_X / 2 : (x1 + x2) / 2
    const adjacent = x2 - x1 === GAP_X
    // The label hangs just above its thread, never on it.
    return { link, above: true, x1, y1, x2, y2, labelX, labelY: (adjacent ? (y1 + y2) / 2 + sag * 0.75 : y2 + 12) - 7, d: `M ${x1} ${y1} C ${x1 + bend} ${y1 + sag}, ${x2 - bend} ${y2 + sag}, ${x2} ${y2}` }
  })
}

function Board({ layout, freezes, bankId }) {
  const [ref, box] = useWidth()
  // Across if it fits, else downwards, else the plain list. The board itself never scrolls.
  const sideways = place(layout, false)
  const down = box > 0 && box / sideways.width < MIN_SCALE
  const plan = down ? place(layout, true) : sideways
  const { at, width, height } = plan
  const scale = box ? Math.min(1, box / width) : 1
  const threads = route(layout, plan, down)

  return (
    <div ref={ref}>
      {box > 0 && (scale < MIN_SCALE ? <Stack layout={layout} freezes={freezes} bankId={bankId} /> : (
    <div
      role="region"
      aria-label="Money trail board"
      className="overflow-hidden rounded-card border border-rule-strong bg-board bg-[radial-gradient(var(--color-board-grain)_1px,transparent_1.5px)] bg-size-[14px_14px]"
    >
      {/* transform, not zoom: zoom breaks the dash that draws the threads. The outer box holds the scaled size. */}
      <div className="mx-auto overflow-hidden" style={{ width: width * scale, height: height * scale }}>
      <div className="relative origin-top-left" style={{ width, height, transform: `scale(${scale})` }}>
        <svg aria-hidden="true" className="absolute inset-0" width={width} height={height} fill="none">
          {threads.map((t) => (
            <path key={t.link.key} d={t.d} pathLength="1" strokeWidth="2.5" strokeLinecap="round" className="animate-thread stroke-thread" />
          ))}
        </svg>
        <ul aria-label="Accounts, in the order the money reached them">
          {layout.nodes.map((n) => (
            <AccountCard key={n.id} node={n} freezes={freezes} bankId={bankId} className="absolute overflow-hidden" style={{ left: at.get(n.id).x, top: at.get(n.id).y, width: W, height: H }} />
          ))}
        </ul>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0" width={width} height={height}>
          {threads.map((t) => <g key={t.link.key}><Pin x={t.x1} y={t.y1} /><Pin x={t.x2} y={t.y2} /></g>)}
        </svg>
        <div aria-hidden="true">
          {threads.map((t) => (
            <div key={t.link.key} style={{ left: t.labelX, top: t.labelY }} className={cx('absolute -translate-x-1/2 rounded-control border border-rule bg-surface/90 px-1.5 py-1 text-center text-xs leading-tight whitespace-nowrap shadow-card', t.above ? '-translate-y-full' : '-translate-y-1/2')}>
              {t.link.hops.slice(0, 2).map((h) => (
                <p key={h.ref}>
                  <span className="block font-mono font-medium tabular-nums">{formatTaka(h.amount)}</span>
                  <span className="block font-mono text-ink-muted">{h.ref}</span>
                </p>
              ))}
              {t.link.hops.length > 2 && <p className="text-ink-muted">+{t.link.hops.length - 2} more</p>}
            </div>
          ))}
        </div>
      </div>
      </div>
    </div>
      ))}
    </div>
  )
}

/** The same board read top to bottom, for a phone. */
function Stack({ layout, freezes, bankId }) {
  return (
    <ul aria-label="Accounts, in the order the money reached them" className="grid grid-cols-[repeat(auto-fill,minmax(min(15rem,100%),1fr))] items-end gap-3 rounded-card border border-rule-strong bg-board p-3">
      {layout.nodes.map((n) => (
        <li key={n.id}>
          {n.in.flatMap((l) => l.hops.map((h) => (
            <p key={h.ref} aria-hidden="true" className="mb-2 ms-5 border-s-2 border-thread py-1 ps-3 text-xs">
              <span className="font-mono font-medium tabular-nums">{formatTaka(h.amount)}</span> from <span className="font-mono">{accountName(l.from)}</span>
              <span className="block font-mono text-ink-muted">{[h.ref, cityTime(h.at)].filter(Boolean).join(' · ')}</span>
            </p>
          )))}
          <ul><AccountCard node={n} freezes={freezes} bankId={bankId} /></ul>
        </li>
      ))}
    </ul>
  )
}

const transferColumns = [
  { key: 'at', header: 'City time', render: (h) => <span className="font-mono">{cityTime(h.at) ?? '—'}</span> },
  { key: 'ref', header: 'Transfer', render: (h) => <span className="font-mono">{h.ref}</span> },
  { key: 'from', header: 'From', render: (h) => <span className="font-mono">{h.from}</span> },
  { key: 'to', header: 'To', render: (h) => <span className="font-mono">{h.to === 'CASH' ? 'Cash' : h.to}</span> },
  { key: 'amount', header: 'Amount', render: (h) => <span className="font-mono">{formatTaka(h.amount)}</span> },
]

function TransferTable({ hops }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="w-fit cursor-pointer rounded-control text-ink-muted hover:text-ink">All {hops.length} transfers as a table</summary>
      <DataTable className="mt-2" label="All transfers" columns={transferColumns} rows={hops} rowKey={(h) => h.ref} />
    </details>
  )
}

export default function MoneyMap({ trail, freezes, bankId }) {
  if (!trail?.hops?.length) {
    return <EmptyState icon="route" title="No money trail yet" body="It appears once the system has traced a transfer for this case." />
  }
  const layout = layoutTrail(trail.hops)
  return (
    <>
      <div className="max-md:hidden"><Board layout={layout} freezes={freezes} bankId={bankId} /></div>
      <div className="md:hidden"><Stack layout={layout} freezes={freezes} bankId={bankId} /></div>
      <TransferTable hops={trail.hops} />
    </>
  )
}
