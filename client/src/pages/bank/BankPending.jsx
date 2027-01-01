import { useAuth } from '../../features/auth/AuthContext.jsx'
import StatusScreen from '../../features/auth/StatusScreen.jsx'

function Row({ term, children }) {
  return (
    <div className="flex justify-between gap-4 py-3">
      <dt className="text-ink-muted">{term}</dt>
      <dd className="font-medium text-end break-all">{children}</dd>
    </div>
  )
}

export default function BankPending() {
  const { user } = useAuth()
  return (
    <StatusScreen tone="warning" icon="clock" stamp="PENDING" title="Your request is with Golden Hour staff">
      <p className="mt-3 max-w-[60ch] text-ink-muted">We'll open {user.bank?.name}'s portal to you once an admin approves it. There's nothing else to do; this page updates by itself.</p>
      <dl className="mt-8 divide-y divide-rule border-y border-rule text-sm">
        <Row term="Officer">{user.fullName}</Row>
        <Row term="Email">{user.email}</Row>
        <Row term="Bank">{user.bank?.name} <span className="font-mono text-ink-muted">{user.bank?.id}</span></Row>
        {user.requestedAt && <Row term="Requested">{new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(user.requestedAt))}</Row>}
      </dl>
    </StatusScreen>
  )
}
