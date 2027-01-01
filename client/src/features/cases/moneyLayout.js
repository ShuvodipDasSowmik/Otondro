/**
 * Turns trail hops into a board: one node per account, one column per hop distance from the victim.
 * Deterministic and pure: the same hops always give the same picture.
 */
export function layoutTrail(hops) {
  const ordered = [...hops].sort((a, b) => String(a.at ?? '').localeCompare(String(b.at ?? '')))
  const nodes = new Map()
  const node = (id, bankId) => {
    if (!nodes.has(id)) nodes.set(id, { id, bankId, in: [], out: [], depth: 0, order: nodes.size })
    const found = nodes.get(id)
    found.bankId ??= bankId
    return found
  }
  const links = new Map() // one thread per pair of accounts, however many transfers ran along it
  for (const hop of ordered) {
    const from = node(hop.from, hop.fromBank)
    // Cash is not an account: each account that cashed out gets its own end card.
    const to = node(hop.to === 'CASH' ? `CASH:${hop.from}` : hop.to, hop.toBank)
    const key = `${from.id}>${to.id}`
    if (!links.has(key)) {
      links.set(key, { key, from, to, hops: [] })
      from.out.push(links.get(key))
      to.in.push(links.get(key))
    }
    links.get(key).hops.push(hop)
  }

  // Money that comes back round a loop must not push the columns outwards for ever.
  const reaches = (start, goal, links, seen = new Set()) =>
    start === goal || links.some((l) => l.from === start && !seen.has(l.to) && seen.add(l.to) && reaches(l.to, goal, links, seen))
  const forward = []
  for (const link of links.values()) {
    link.back = reaches(link.to, link.from, forward) // money returning to an earlier account
    if (!link.back) forward.push(link)
  }
  for (let pass = 0; pass < nodes.size; pass++) {
    for (const { from, to } of forward) to.depth = Math.max(to.depth, from.depth + 1)
  }

  const columns = []
  for (const n of nodes.values()) (columns[n.depth] ??= []).push(n)
  for (const column of columns) {
    // Next to where the money came from, then by when it first got there.
    const source = (n) => Math.min(...n.in.filter((l) => l.from.depth < n.depth).map((l) => l.from.row), Infinity)
    column.sort((a, b) => source(a) - source(b) || a.order - b.order)
    column.forEach((n, row) => { n.row = row })
  }

  for (const n of nodes.values()) {
    const sum = (list) => list.flatMap((l) => l.hops).reduce((total, h) => total + (h.amount ?? 0), 0)
    n.cash = n.id.startsWith('CASH:')
    // "?TX-1" is how the tracer names an account at a bank that is not connected.
    n.limited = !n.cash && (n.id.startsWith('?') || !n.bankId)
    n.victim = n.in.every((l) => l.back)
    n.received = sum(n.in)
    n.sent = sum(n.out)
    n.remaining = Math.max(0, n.received - n.sent)
    n.frozen = n.in.some((l) => l.hops.some((h) => h.frozen))
    n.otherCases = Math.max(0, ...n.in.flatMap((l) => l.hops.map((h) => h.otherCases ?? 0)))
  }
  return { columns, links: [...links.values()], nodes: columns.flat() }
}
