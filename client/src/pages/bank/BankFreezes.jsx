import { Link } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import DataTable from '../../components/DataTable.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import { useAuth } from '../../features/auth/AuthContext.jsx'
import { SourceCitation } from '../../features/cases/CaseParts.jsx'
import { bnProps, caseRef } from '../../features/cases/format.js'
import { byUrgency, FreezeState, heldTotal, isEnded, isHeld, isTemporary } from '../../features/cases/freezes.jsx'
import { freezeFlow } from '../../features/diagrams/bankDiagrams.js'
import { formatTaka, issuerName } from '../../features/documents/format.js'
import { usePolling } from '../../hooks/usePolling.js'
import { bankCases, bankFreezes } from '../../lib/api.js'

// The case list only names the rows, so its failure leaves a plain "View case" link.
const load = async () => {
  const [list, cases] = await Promise.all([bankFreezes(), bankCases({ run: 'all' }).catch(() => null)])
  return { freezes: list.freezes, cases: Object.fromEntries((cases?.cases ?? []).map((c) => [c.id, c])) }
}

const columnsFor = (cases, bankId) => [
  {
    key: 'account',
    header: 'Account',
    render: (f) => (
      <>
        <span className="font-mono whitespace-nowrap">{f.accountId}</span>
        {f.bankId && <span className="block text-xs text-ink-muted whitespace-nowrap">{f.bankId === bankId ? 'your bank' : issuerName(f.bankId)}</span>}
      </>
    ),
  },
  { key: 'amount', header: 'Amount', align: 'end', render: (f) => <span className="font-mono">{formatTaka(f.amount)}</span> },
  { key: 'state', header: 'State', render: (f) => <FreezeState freeze={f} /> },
  { key: 'basis', header: 'Document', render: (f) => (f.basis ? <SourceCitation documentId={f.basis} /> : '—') },
  {
    key: 'case',
    header: 'Case',
    block: true,
    render: (f) => {
      if (!f.caseId) return '—'
      const found = cases[f.caseId]
      const title = found?.title || found?.summary
      return (
        <Link to={`/bank/cases/${encodeURIComponent(f.caseId)}`} className="block rounded-control group">
          <span className="font-mono text-primary underline group-hover:no-underline whitespace-nowrap">{found ? caseRef(found) : 'View case'}</span>
          {title && <span className="block max-w-[34ch] text-ink-muted line-clamp-2" {...bnProps(title)}>{title}</span>}
        </Link>
      )
    },
  },
]

const groups = [
  { title: 'Temporary', hint: 'Soonest to end first. A temporary freeze lapses unless it is confirmed.', test: isTemporary },
  { title: 'Held', hint: 'Confirmed, or waiting for review', test: (f) => isHeld(f) && !isTemporary(f) },
  { title: 'In progress', test: (f) => !isHeld(f) && !isEnded(f) },
  { title: 'Ended', hint: 'Released, lapsed or rejected', test: isEnded },
]

function Totals({ freezes, bank }) {
  const mine = freezes.filter((f) => f.bankId === bank.id)
  const others = freezes.filter((f) => f.bankId !== bank.id)
  const temporary = freezes.filter(isTemporary).length
  return (
    <p className="mt-2 text-ink-muted">
      <span className="font-mono tabular-nums text-ink">{formatTaka(heldTotal(mine))}</span> held in {bank.name} accounts
      {heldTotal(others) > 0 && <> · <span className="font-mono tabular-nums text-ink">{formatTaka(heldTotal(others))}</span> at other banks, on your cases</>}
      {temporary > 0 && <> · <span className="font-medium text-danger">{temporary} temporary</span></>}
    </p>
  )
}

export default function BankFreezes() {
  const { user } = useAuth()
  const { data, error, loading, reload } = usePolling(load, 10_000)
  const columns = data && columnsFor(data.cases, user.bank?.id)

  return (
    <>
      <div className="flex items-center gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-balance">Freezes for {user.bank?.name}</h1>
        <DiagramInfo diagram={freezeFlow} />
      </div>
      {data?.freezes.length > 0 && <Totals freezes={data.freezes} bank={user.bank} />}
      {!data && error && <ErrorState className="mt-6" title="Couldn't load freezes" body={`${error.message} Freezes themselves are unaffected.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh. Showing the last list; trying again shortly.</Alert>}
      {data && (data.freezes.length === 0 ? (
        <EmptyState className="mt-6" icon="lock" title={`No freezes at ${user.bank?.name}`} body={`When the system freezes money in a ${user.bank?.name} account, or on one of your cases, it shows here with its document and expiry.`} />
      ) : (
        <div className="mt-6 space-y-6">
          {groups.map((group) => {
            const rows = data.freezes.filter(group.test).sort(byUrgency)
            if (rows.length === 0) return null
            return (
              <section key={group.title}>
                <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                  {group.title}<span className="font-normal tabular-nums text-ink-muted">{rows.length}</span>
                  {group.hint && <span className="font-normal text-ink-muted">· {group.hint}</span>}
                </h2>
                <DataTable label={`${group.title} freezes`} columns={columns} rows={rows} rowKey={(f) => f.id} rowClassName={(f) => (isTemporary(f) ? 'bg-danger-tint/40' : undefined)} />
              </section>
            )
          })}
        </div>
      ))}
    </>
  )
}
