import { useEffect } from 'react'
import Button from '../../components/Button.jsx'
import Icon from '../../components/Icon.jsx'
import { useAuth } from './AuthContext.jsx'
import { useSignOut } from './useSignOut.js'

const POLL_MS = 5000
const tones = { warning: 'border-warning text-warning', danger: 'border-danger text-danger' }

/** Pending / suspended page. Polls me(); the route guard moves on when access changes. */
export default function StatusScreen({ tone, icon, stamp, title, children }) {
  const { refresh, error } = useAuth()
  const [signOut, signingOut] = useSignOut()

  useEffect(() => {
    let timer
    let stopped = false
    const poll = async () => {
      await refresh()
      if (!stopped) timer = setTimeout(poll, POLL_MS)
    }
    timer = setTimeout(poll, POLL_MS)
    return () => { stopped = true; clearTimeout(timer) }
  }, [refresh])

  return (
    <main className="mx-auto max-w-lg px-4 py-16 sm:py-24">
      <span className={`animate-stamp inline-flex items-center gap-2 rounded-control border-2 px-3 py-1.5 font-display text-lg font-bold tracking-wide shadow-stamp ${tones[tone]}`}>
        <Icon name={icon} className="size-5" />{stamp}
      </span>
      <h1 className="mt-6 font-display text-3xl font-semibold tracking-tight">{title}</h1>
      {children}
      {error && <p role="status" className="mt-4 text-sm text-danger">Couldn't reach the server. Trying again.</p>}
      <Button variant="secondary" loading={signingOut} loadingText="Signing out…" onClick={() => signOut('/bank/login')} className="mt-8">Back to sign-in</Button>
    </main>
  )
}
