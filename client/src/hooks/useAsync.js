import { useCallback, useEffect, useRef, useState } from 'react'

/** Loads data on mount. reload() keeps the old data on screen while it refetches. */
export function useAsync(fn) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const run = ++latest.current
    setState((s) => ({ ...s, error: null, loading: true }))
    try {
      const data = await fn()
      if (run === latest.current) setState({ data, error: null, loading: false })
    } catch (error) {
      if (run === latest.current) setState((s) => ({ ...s, error, loading: false }))
    }
  }, [fn])

  useEffect(() => { reload() }, [reload])

  return { ...state, reload }
}
