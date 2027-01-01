import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import Icon from '../Icon.jsx'
import Shell from './Shell.jsx'

const items = [
  { to: '/bank/cases', icon: 'inbox', label: 'Cases', group: 'Casework' },
  { to: '/bank/freezes', icon: 'lock', label: 'Freezes' },
  { to: '/bank/corrections', icon: 'undo', label: 'Corrections' },
  { to: '/bank/documents', icon: 'book', label: 'Documents', group: 'What decisions rest on' },
  { to: '/bank/notices', icon: 'megaphone', label: 'Notices' },
  { to: '/bank/settings', icon: 'user', label: 'Profile', group: 'Account' },
]

export default function BankLayout() {
  const { user, refresh } = useAuth()
  const { pathname } = useLocation()

  // Re-check access on navigation so a suspension shows up without a reload.
  const lastPath = useRef(pathname)
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    refresh()
  }, [pathname, refresh])

  return (
    <Shell
      items={items}
      detail={user.jobTitle}
      mobileTitle="Golden Hour"
      context={
        <p className="mt-2 mx-2 inline-flex items-center gap-2 rounded-control bg-sunk px-2 py-1.5 font-medium">
          <Icon name="bank" />{user.bank?.name} <span className="font-mono text-ink-muted">{user.bank?.id}</span>
        </p>
      }
      mobileExtra={
        <span className="ms-auto inline-flex items-center gap-1.5 h-7 px-2 rounded-control bg-sunk text-xs font-medium">
          <Icon name="bank" className="size-3.5" />{user.bank?.id}
        </span>
      }
    >
      <Outlet />
    </Shell>
  )
}
