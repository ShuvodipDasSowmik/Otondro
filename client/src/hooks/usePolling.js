import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Like useAsync, but also refetches quietly every `ms` while the tab is visible.
 * Old data stays on screen, and an unchanged answer causes no re-render.
 * keepPolling(data) returns false once nothing more can change.
 */
export function usePolling(fn, ms, keepPolling) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const latest = useRef(0)
  const busy = useRef(false)
  const snapshot = useRef('')

  const load = useCallback(async (quiet) => {
    if (quiet && busy.current) return
    const run = ++latest.current
    busy.current = true
    if (!quiet) setState((s) => ({ ...s, error: null, loading: true }))
    try {
      const data = await fn()
      if (run !== latest.current) return
      const json = JSON.stringify(data)
      const same = json === snapshot.current
      snapshot.current = json
      setState((s) => (same && !s.error && !s.loading ? s : { data: same ? s.data : data, error: null, loading: false }))
    } catch (error) {
      if (run === latest.current) setState((s) => ({ ...s, error, loading: false }))
    } finally {
      if (run === latest.current) busy.current = false
    }
  }, [fn])

  useEffect(() => { load() }, [load])

  const active = state.error?.status !== 404 && (!state.data || !keepPolling || keepPolling(state.data))
  useEffect(() => {
    if (!active) return
    const tick = () => { if (!document.hidden) load(true) }
    const timer = setInterval(tick, ms)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [active, load, ms])

  const reload = useCallback(() => load(false), [load])
  return { ...state, reload }
}
