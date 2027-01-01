import { Link } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import DataTable from '../../components/DataTable.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import StatusPill from '../../components/StatusPill.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import { SourceCitation } from '../../features/cases/CaseParts.jsx'
import { cityTime } from '../../features/cases/format.js'
import { formatTaka, humanize, issuerName } from '../../features/documents/format.js'
import { usePolling } from '../../hooks/usePolling.js'
import { bankFreezes } from '../../lib/api.js'

const load = () => bankFreezes()

const isTemporary = (f) => f.status === 'ACTIVE' && f.kind === 'TEMPORARY'

function FreezeState({ freeze }) {
  const ends = cityTime(freeze.expiresCityAt)
  if (freeze.status === 'ACTIVE') {
    if (freeze.kind === 'TEMPORARY') return <StatusPill status="temporary">{ends ? `Temporary, ends ${ends}` : 'Temporary'}</StatusPill>
    return <StatusPill status="frozen">Confirmed</StatusPill>
  }
  if (freeze.status === 'RELEASED') return <StatusPill status="released" />
  if (freeze.status === 'REJECTED') return <StatusPill status="rejected" />
  if (freeze.status === 'LAPSED') return <StatusPill status="none">Lapsed</StatusPill>
  return <StatusPill status="pending">{humanize(freeze.status)}</StatusPill>
}

const columns = [
  {
    key: 'account',
    header: 'Account',
    render: (f) => (
      <>
        <span className="font-mono whitespace-nowrap">{f.accountId}</span>
        {f.bankId && <span className="block text-xs text-ink-muted whitespace-nowrap">{issuerName(f.bankId)}</span>}
      </>
    ),
  },
  { key: 'amount', header: 'Amount', align: 'end', render: (f) => <span className="font-mono">{formatTaka(f.amount)}</span> },
  { key: 'state', header: 'State', render: (f) => <FreezeState freeze={f} /> },
  { key: 'basis', header: 'Document', render: (f) => (f.basis ? <SourceCitation documentId={f.basis} /> : '—') },
  {
    key: 'case',
    header: 'Case',
    render: (f) => (f.caseId
      ? <Link to={`/bank/cases/${encodeURIComponent(f.caseId)}`} className="text-primary underline whitespace-nowrap">View case</Link>
      : '—'),
  },
]

export default function BankFreezes() {
  const { user } = useAuth()
  const { data, error, loading, reload } = usePolling(load, 10_000)

  return (
    <>
      <h1 className="font-display text-3xl font-semibold tracking-tight">Freezes at {user.bank?.name}</h1>
      {!data && error && <ErrorState className="mt-6" title="Couldn't load freezes" body={`${error.message} Freezes themselves are unaffected.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last list; trying again shortly.</Alert>}
      {data && (data.freezes.length === 0 ? (
        <EmptyState className="mt-6" icon="lock" title={`No freezes at ${user.bank?.name}`} body={`When the system freezes money in a ${user.bank?.name} account, it shows here with its document and expiry.`} />
      ) : (
        <DataTable className="mt-6" label="Freezes" columns={columns} rows={data.freezes} rowKey={(f) => f.id} rowClassName={(f) => (isTemporary(f) ? 'bg-danger-tint/40' : undefined)} />
      ))}
    </>
  )
}
