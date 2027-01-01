// A small box-and-arrow diagram drawn from data. Boxes sit on a grid, arrows find their own way.
//   nodes: [{ id, label, sub?, col, row, tone? }]   tone: code | ai | stat | store | stop | plain
//   edges: [{ from, to, label?, dashed?, route? }]   route: 'hv' (default) | 'vh' | 'above' | 'below'
const W = 184
const H = 64
const PITCH_X = 268
const PITCH_Y = 122
const PAD = 14
const LANE = 30

const tones = {
  plain: { box: 'fill-surface stroke-rule-strong', swatch: null },
  code: { box: 'fill-primary-tint stroke-primary', swatch: 'bg-primary-tint border-primary', name: 'Code' },
  ai: { box: 'fill-ai-tint stroke-ai', swatch: 'bg-ai-tint border-ai', name: 'AI call' },
  stat: { box: 'fill-freeze-tint stroke-freeze', swatch: 'bg-freeze-tint border-freeze', name: 'Statistics' },
  store: { box: 'fill-sunk stroke-rule-strong', swatch: 'bg-sunk border-rule-strong', name: 'Stored' },
  stop: { box: 'fill-danger-tint stroke-danger', swatch: 'bg-danger-tint border-danger', name: 'Stopped' },
}

/** Points of an arrow from box a to box b, and where its label goes. */
function routeOf(a, b, route) {
  const ac = { x: a.x + W / 2, y: a.y + H / 2 }
  const bc = { x: b.x + W / 2, y: b.y + H / 2 }
  if (route === 'above' || route === 'below') {
    const down = route === 'below'
    const lane = down ? Math.max(a.y, b.y) + H + LANE : Math.min(a.y, b.y) - LANE
    // Offset from the centre so it never lies on top of a straight vertical arrow.
    const ax = ac.x + 24
    const bx = bc.x - 24
    return {
      points: [[ax, down ? a.y + H : a.y], [ax, lane], [bx, lane], [bx, down ? b.y + H : b.y]],
      label: [(ax + bx) / 2, lane + 4], onLine: true,
    }
  }
  if (a.y === b.y) {
    const right = b.x > a.x
    const from = right ? a.x + W : a.x
    const to = right ? b.x : b.x + W
    return { points: [[from, ac.y], [to, ac.y]], label: [(from + to) / 2, ac.y - 8] }
  }
  const down = b.y > a.y
  if (a.x === b.x) {
    const from = down ? a.y + H : a.y
    const to = down ? b.y : b.y + H
    return { points: [[ac.x, from], [ac.x, to]], label: [ac.x + 8, (from + to) / 2 + 4], side: true }
  }
  const right = b.x > a.x
  if (route === 'vh') {
    return {
      points: [[ac.x, down ? a.y + H : a.y], [ac.x, bc.y], [right ? b.x : b.x + W, bc.y]],
      label: [ac.x + 8, down ? a.y + H + 32 : a.y - 24], side: true,
    }
  }
  return {
    points: [[right ? a.x + W : a.x, ac.y], [bc.x, ac.y], [bc.x, down ? b.y : b.y + H]],
    label: [bc.x + 8, down ? b.y - 24 : b.y + H + 32], side: true,
  }
}

export default function Diagram({ nodes, edges, title }) {
  const above = edges.some((e) => e.route === 'above') ? LANE : 0
  const below = edges.some((e) => e.route === 'below') ? LANE : 0
  const placed = new Map(nodes.map((n) => [n.id, { ...n, x: PAD + n.col * PITCH_X, y: PAD + above + n.row * PITCH_Y }]))
  const width = Math.max(...nodes.map((n) => n.col)) * PITCH_X + W + PAD * 2
  const height = Math.max(...nodes.map((n) => n.row)) * PITCH_Y + H + PAD * 2 + above + below
  const legend = Object.entries(tones).filter(([key, t]) => t.swatch && nodes.some((n) => n.tone === key))

  return (
    <figure>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}: ${nodes.map((n) => n.label).join(', ')}`}
          className="mx-auto block h-auto w-full" style={{ maxWidth: width, minWidth: Math.min(width, width * 0.72) }}>
          {edges.map((e) => {
            const { points, label, side, onLine } = routeOf(placed.get(e.from), placed.get(e.to), e.route)
            const [x, y] = points.at(-1)
            const [px, py] = points.at(-2)
            const dx = Math.sign(x - px)
            const dy = Math.sign(y - py)
            const line = [...points.slice(0, -1), [x - dx * 7, y - dy * 7]]
            return (
              <g key={`${e.from}-${e.to}-${e.label ?? ''}`}>
                <polyline points={line.join(' ')} fill="none" strokeWidth="1.6" strokeLinejoin="round"
                  strokeDasharray={e.dashed ? '5 5' : undefined} className="stroke-ink-muted" />
                <polygon className="fill-ink-muted"
                  points={`${x},${y} ${x - dx * 9 - dy * 5},${y - dy * 9 - dx * 5} ${x - dx * 9 + dy * 5},${y - dy * 9 + dx * 5}`} />
                {e.label && (
                  <text x={label[0]} y={label[1]} textAnchor={side ? 'start' : 'middle'} strokeWidth={onLine ? 10 : 4}
                    className="fill-ink-muted stroke-surface text-[12px]" style={{ paintOrder: 'stroke' }}>{e.label}</text>
                )}
              </g>
            )
          })}
          {[...placed.values()].map((n) => (
            <g key={n.id}>
              <rect x={n.x} y={n.y} width={W} height={H} rx="6" strokeWidth="1.4" className={(tones[n.tone] ?? tones.plain).box} />
              <text x={n.x + W / 2} y={n.y + (n.sub ? 28 : 37)} textAnchor="middle" className="fill-ink text-[14px] font-semibold">{n.label}</text>
              {n.sub && <text x={n.x + W / 2} y={n.y + 47} textAnchor="middle" className="fill-ink-muted text-[12px]">{n.sub}</text>}
            </g>
          ))}
        </svg>
      </div>
      {legend.length > 0 && (
        <figcaption className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-ink-muted">
          {legend.map(([key, t]) => (
            <span key={key} className="inline-flex items-center gap-1.5">
              <span className={`size-3 rounded-sm border ${t.swatch}`} />{t.name}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  )
}
