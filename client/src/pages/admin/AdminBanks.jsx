import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import DataTable from '../../components/DataTable.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Modal from '../../components/Modal.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import StatusPill from '../../components/StatusPill.jsx'
import { useToast } from '../../components/Toast.jsx'
import { bankAccess } from '../../features/diagrams/adminDiagrams.js'
import { approveBank, approveOfficer, rejectOfficer, suspendBank } from '../../lib/api.js'

export default function AdminBanks() {
  const { data, error, loading, reload } = useOutletContext()
  const toast = useToast()
  const [busy, setBusy] = useState(null) // key of the action in flight
  const [confirm, setConfirm] = useState(null) // bank to suspend

  async function run(key, call, success, failure) {
    setBusy(key)
    try {
      await call()
      await reload()
      toast(success)
    } catch (e) {
      const why = e.unreachable ? "the server didn't answer" : e.message.replace(/\.$/, '')
      toast(`Couldn't ${failure}: ${why}. Nothing changed. Try again.`, 'error')
      reload()
    } finally {
      setBusy(null)
      setConfirm(null)
    }
  }

  const button = (key, props) => <Button size="sm" loading={busy === key} disabled={busy !== null} {...props} />

  function bankAction(bank) {
    const key = `bank:${bank.id}`
    const open = (success, verb) => run(key, () => approveBank(bank.id), success, `${verb} ${bank.name}`)
    if (bank.portalStatus === 'pending') {
      return button(key, { loadingText: 'Approving…', onClick: () => open(`${bank.name} approved. Its officers can sign in now.`, 'approve'), children: 'Approve' })
    }
    if (bank.portalStatus === 'approved') {
      return button(key, { variant: 'danger-quiet', loadingText: 'Suspending…', onClick: () => setConfirm(bank), children: 'Suspend' })
    }
    if (bank.portalStatus === 'suspended') {
      return button(key, { variant: 'secondary', loadingText: 'Reopening…', onClick: () => open(`${bank.name}'s portal is open again.`, 'reopen'), children: 'Reopen' })
    }
    return <span className="text-ink-muted">—</span>
  }

  function requests(bank) {
    const pending = bank.requests.filter((r) => r.status === 'pending')
    if (!pending.length) return null
    // While the bank itself is pending, "Approve" on the row approves its officers.
    const canApprove = bank.portalStatus !== 'pending'
    return (
      <ul className="mt-2 space-y-2">
        {pending.map((r) => {
          const approveKey = `approve:${r.userId}`
          const rejectKey = `reject:${r.userId}`
          return (
            <li key={r.userId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="min-w-0 text-ink-muted">
                <span className="text-ink">{r.fullName}</span>{r.jobTitle && `, ${r.jobTitle}`}
                <span className="block break-all">{r.email} · {new Date(r.requestedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </span>
              <span className="flex gap-1">
                {canApprove && button(approveKey, {
                  variant: 'secondary',
                  loadingText: 'Approving…',
                  'aria-label': `Approve ${r.fullName}`,
                  onClick: () => run(approveKey, () => approveOfficer(r.userId), `${r.fullName} approved.`, `approve ${r.fullName}`),
                  children: 'Approve officer',
                })}
                {button(rejectKey, {
                  variant: 'danger-quiet',
                  loadingText: 'Rejecting…',
                  'aria-label': `Reject ${r.fullName}`,
                  onClick: () => run(rejectKey, () => rejectOfficer(r.userId), `${r.fullName}'s request is rejected.`, `reject ${r.fullName}`),
                  children: 'Reject',
                })}
              </span>
            </li>
          )
        })}
      </ul>
    )
  }

  const columns = [
    { key: 'bank', header: 'Bank', block: true, render: (b) => <><span className="font-medium">{b.name}</span> <span className="font-mono text-ink-muted">{b.id}</span>{requests(b)}</> },
    { key: 'portal', header: 'Portal', render: (b) => <StatusPill status={b.portalStatus} /> },
    { key: 'officers', header: 'Officers', align: 'end', render: (b) => b.officers },
    { key: 'cases', header: data?.latestRunId ? `Cases, ${data.latestRunId}` : 'Cases this run', align: 'end', render: (b) => b.casesThisRun },
    { key: 'action', header: 'Action', align: 'end', render: bankAction },
  ]

  const suspending = confirm && busy === `bank:${confirm.id}`

  return (
    <>
      <div className="flex items-center gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Banks</h1>
        <DiagramInfo diagram={bankAccess} />
      </div>
      <p className="mt-2 max-w-[68ch] text-ink-muted">Suspending a bank closes its portal only. The AI keeps handling every case that involves it.</p>

      {!data && error && <ErrorState className="mt-6" title="Couldn't load banks" body="The server didn't answer. No bank's status changed." onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-6" />}
      {data && error && (
        <Alert tone="danger" className="mt-6">
          Couldn't refresh the list; it may be out of date. <button type="button" onClick={reload} className="underline">Try again</button>
        </Alert>
      )}
      {data && (data.banks.length === 0 ? (
        <EmptyState className="mt-6" title="No bank has signed up yet" body="Officers request access from the bank portal. Requests appear here for approval." />
      ) : (
        <DataTable
          className="mt-6"
          label="Banks"
          columns={columns}
          rows={data.banks}
          rowKey={(b) => b.id}
          rowClassName={(b) => (b.requests.some((r) => r.status === 'pending') ? 'bg-warning-tint/50' : '')}
        />
      ))}

      <Modal
        open={confirm !== null}
        onClose={() => !suspending && setConfirm(null)}
        title={`Suspend ${confirm?.name}'s portal?`}
        actions={confirm && (
          <>
            <Button variant="secondary" disabled={suspending} onClick={() => setConfirm(null)}>Keep it open</Button>
            <Button
              variant="danger"
              loading={suspending}
              loadingText="Suspending…"
              onClick={() => run(`bank:${confirm.id}`, () => suspendBank(confirm.id), `${confirm.name}'s portal is suspended.`, `suspend ${confirm.name}`)}
            >
              Suspend portal
            </Button>
          </>
        )}
      >
        Its officers lose access at once. The AI keeps handling every case that involves the bank.
      </Modal>
    </>
  )
}
