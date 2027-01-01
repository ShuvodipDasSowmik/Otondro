import { useState } from 'react'
import { Link } from 'react-router-dom'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Modal from '../../components/Modal.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import { useToast } from '../../components/Toast.jsx'
import { bnProps } from '../../features/cases/format.js'
import { noticeFlow } from '../../features/diagrams/bankDiagrams.js'
import NoticeForm from '../../features/notices/NoticeForm.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { bankNotices, createNotice, deleteNotice, replaceNotice } from '../../lib/api.js'

function NoticeItem({ notice, onReplace, onRemove }) {
  const quoted = notice.timesQuoted
  return (
    <li className="rounded-card border border-rule bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-60 break-words">
          <h2 className="font-semibold" {...bnProps(notice.title)}>{notice.title}</h2>
          <p className="mt-1 text-sm max-w-[62ch] whitespace-pre-wrap" {...bnProps(notice.body)}>{notice.body}</p>
          <p className="mt-2 text-sm text-ink-muted">
            {quoted ? `Quoted in ${quoted} ${quoted === 1 ? 'answer' : 'answers'}` : 'Not quoted yet'}
            {quoted > 0 && notice.lastCaseId && (
              <> · <Link to={`/bank/cases/${encodeURIComponent(notice.lastCaseId)}`} className="underline">last case</Link></>
            )}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onReplace} aria-label={`Replace ${notice.title}`}><Icon name="pencil" />Replace</Button>
        <Button variant="danger-quiet" size="sm" onClick={onRemove} aria-label={`Remove ${notice.title}`}><Icon name="trash" />Remove</Button>
      </div>
    </li>
  )
}

export default function BankNotices() {
  const { data, error, loading, reload } = useAsync(bankNotices)
  const toast = useToast()
  const [editing, setEditing] = useState(null) // null closed, {} new, notice = replacing it
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)

  const notices = data?.notices ?? []

  async function save(values) {
    try {
      await (editing.id ? replaceNotice(editing.id, values) : createNotice(values))
    } catch (e) {
      toast("Notice wasn't saved.", 'error')
      throw e
    }
    setEditing(null)
    toast('Notice saved. The next answer will use it.')
    reload()
  }

  async function remove() {
    setBusy(true)
    try {
      await deleteNotice(removing.id)
      if (editing?.id === removing.id) setEditing(null)
      toast("Notice removed. The next answer won't use it.")
    } catch (e) {
      toast(`Notice wasn't removed. ${e.message}`, 'error')
    }
    setBusy(false)
    setRemoving(null)
    reload()
  }

  const addButton = (
    <Button onClick={() => setEditing({})}><Icon name="plus" />Add notice</Button>
  )

  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex items-center gap-2">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Notices</h1>
          <DiagramInfo diagram={noticeFlow} />
        </div>
        <span className="ms-auto">{addButton}</span>
      </div>
      <Alert tone="info" className="mt-4">
        <span className="font-semibold">Notices only help answer questions.</span> They can never allow a freeze your bank's documents don't allow. Changes apply to the next answer.
      </Alert>

      {editing && <NoticeForm key={editing.id ?? 'new'} notice={editing.id ? editing : null} onSave={save} onCancel={() => setEditing(null)} />}

      {!data && error && <ErrorState className="mt-5" title="Couldn't load notices" body={`${error.message} Existing notices are still used in answers.`} onRetry={reload} retrying={loading} />}
      {!data && !error && <Skeleton className="mt-5" />}
      {data && error && <Alert tone="warning" className="mt-4">Couldn't refresh the list. {error.message}</Alert>}
      {data && (notices.length === 0 ? (
        <EmptyState className="mt-5" icon="megaphone" title="No notices yet" body="Add opening hours or service changes. The AI quotes them when callers ask." />
      ) : (
        <ul className="mt-5 space-y-3">
          {notices.map((n) => (
            <NoticeItem key={n.id} notice={n} onReplace={() => { setEditing(n); window.scrollTo(0, 0) }} onRemove={() => setRemoving(n)} />
          ))}
        </ul>
      ))}

      <Modal
        open={removing !== null}
        onClose={() => !busy && setRemoving(null)}
        title="Remove this notice?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)} disabled={busy}>Keep it</Button>
            <Button variant="danger" onClick={remove} loading={busy} loadingText="Removing…">Remove notice</Button>
          </>
        }
      >
        “{removing?.title}” will no longer be used in answers.
      </Modal>
    </>
  )
}
