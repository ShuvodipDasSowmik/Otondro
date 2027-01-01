// What this officer has already looked at, kept in this browser only.
const SEEN = 'gh.seenCases'
const ORDER = 'gh.caseOrder'

function read(store, key, fallback) {
  try {
    return JSON.parse(store.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
function write(store, key, value) {
  try {
    store.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the marks are a convenience, nothing depends on them.
  }
}

/** { [caseId]: updatedAt as it was when the officer last had the case open } */
export const seenCases = () => read(localStorage, SEEN, {})
export function markSeen({ id, updatedAt }) {
  const seen = seenCases()
  if (seen[id] === updatedAt) return
  delete seen[id]
  const entries = [...Object.entries(seen), [id, updatedAt]].slice(-500)
  write(localStorage, SEEN, Object.fromEntries(entries))
}
export const updatedSinceSeen = (item, seen) => item.id in seen && seen[item.id] !== item.updatedAt

/** The list as the officer last saw it: { ids, search, opened }. Used for previous/next and for coming back. */
export const caseOrder = () => read(sessionStorage, ORDER, { ids: [], search: '', opened: null })
export const saveCaseOrder = (patch) => write(sessionStorage, ORDER, { ...caseOrder(), ...patch })
