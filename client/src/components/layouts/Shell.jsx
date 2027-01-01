import { useEffect, useState } from 'react'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import { useSignOut } from '../../features/auth/useSignOut.js'
import MobileNav from './MobileNav.jsx'
import SideNav from './SideNav.jsx'

export default function Shell({ items, context, detail, mobileTitle, mobileExtra, children }) {
  const { user } = useAuth()
  const [signOut, signingOut] = useSignOut()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-ink focus:px-3 focus:py-2 focus:text-sm focus:text-on-ink">Skip to content</a>
      <SideNav open={open} onClose={() => setOpen(false)} items={items} context={context} person={user.fullName} detail={detail} onSignOut={() => signOut()} signingOut={signingOut} />
      <div className="flex-1 min-w-0">
        <MobileNav title={mobileTitle} open={open} onOpen={() => setOpen(true)}>{mobileExtra}</MobileNav>
        <main id="main" className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 sm:py-8">{children}</main>
      </div>
    </div>
  )
}
