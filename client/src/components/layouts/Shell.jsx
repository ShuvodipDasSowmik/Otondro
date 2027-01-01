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
      <SideNav open={open} onClose={() => setOpen(false)} items={items} context={context} person={user.fullName} detail={detail} onSignOut={() => signOut()} signingOut={signingOut} />
      <div className="flex-1 min-w-0">
        <MobileNav title={mobileTitle} open={open} onOpen={() => setOpen(true)}>{mobileExtra}</MobileNav>
        <main className="mx-auto max-w-6xl px-4 sm:px-6 py-8">{children}</main>
      </div>
    </div>
  )
}
