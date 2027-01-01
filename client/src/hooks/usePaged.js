import { useState } from 'react'

export const PAGE_SIZE = 20

/** One page of a list already in memory. A new `resetKey` (filter, sort) goes back to the first page. */
export function usePaged(items, size = PAGE_SIZE, resetKey = '', start = 0) {
  const [state, setState] = useState({ page: start, key: resetKey })
  const wanted = state.key === resetKey ? state.page : start
  const page = Math.max(0, Math.min(wanted, Math.ceil(items.length / size) - 1))
  const from = page * size
  const rows = items.slice(from, from + size)
  const go = (next) => setState({ page: next, key: resetKey })
  return {
    rows,
    pager: {
      from: from + 1,
      to: from + rows.length,
      total: items.length,
      onPrevious: page > 0 ? () => go(page - 1) : null,
      onNext: from + size < items.length ? () => go(page + 1) : null,
    },
  }
}
