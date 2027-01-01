import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import * as api from '../../lib/api.js'

const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

export const homeFor = (user) => {
  if (user.role === 'admin') return '/admin/banks'
  if (user.access === 'pending') return '/bank/pending'
  if (user.access === 'suspended') return '/bank/suspended'
  return '/bank/cases'
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null) // me() failed for a reason other than "signed out"
  const [rejected, setRejected] = useState(false)

  // A rejected officer is signed out at once, wherever the user object came from.
  const accept = useCallback(async (next) => {
    const isRejected = next?.access === 'rejected'
    if (isRejected) await api.logout().catch(() => {})
    setRejected(isRejected)
    setUser(isRejected ? null : next)
    setError(null)
    return isRejected ? null : next
  }, [])

  const refresh = useCallback(async () => {
    try {
      const { user: next } = await api.me()
      await accept(next)
    } catch (e) {
      if (e.status === 401) {
        setUser(null)
        setError(null)
      } else {
        setError(e)
      }
    } finally {
      setLoading(false)
    }
  }, [accept])

  useEffect(() => { refresh() }, [refresh])

  useEffect(() => api.onAuthEvent((event) => {
    if (event === 'lost') setUser(null)
    else refresh()
  }), [refresh])

  const value = useMemo(() => ({
    user,
    loading,
    error,
    rejected,
    refresh,
    retry: () => { setLoading(true); return refresh() },
    login: async (values) => accept((await api.login(values)).user),
    signup: async (values) => accept((await api.signup(values)).user),
    logout: async () => {
      // Throws if the server is unreachable: the cookies would still be valid.
      await api.logout()
      setRejected(false)
      setUser(null)
    },
  }), [user, loading, error, rejected, refresh, accept])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
