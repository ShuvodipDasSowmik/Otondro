import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../../components/Toast.jsx'
import { useAuth } from './AuthContext.jsx'

export function useSignOut() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  async function signOut(to) {
    setBusy(true)
    try {
      await logout()
      if (to) navigate(to)
    } catch {
      toast("Couldn't sign out: the server didn't answer. You're still signed in. Try again.", 'error')
    } finally {
      setBusy(false)
    }
  }
  return [signOut, busy]
}
