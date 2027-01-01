import { useAuth } from '../../features/auth/AuthContext.jsx'
import StatusScreen from '../../features/auth/StatusScreen.jsx'

export default function BankSuspended() {
  const { user } = useAuth()
  const bank = user.bank?.name
  return (
    <StatusScreen tone="danger" icon="pause" stamp="SUSPENDED" title={`${bank}'s portal is suspended`}>
      <p className="mt-3 max-w-[60ch] text-ink-muted">You can't see cases or freezes while it's suspended. The AI still handles every case involving {bank} and keeps the full record, which reappears when the portal reopens.</p>
      {user.bank?.suspendedAt && <p className="mt-4 text-sm text-ink-muted">Suspended on {new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(user.bank.suspendedAt))}.</p>}
      <p className="mt-4 text-sm text-ink-muted">Contact Golden Hour staff to reopen it.</p>
    </StatusScreen>
  )
}
