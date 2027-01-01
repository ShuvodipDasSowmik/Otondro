import { useState } from 'react'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import TextArea from '../../components/TextArea.jsx'
import TextField from '../../components/TextField.jsx'

/** Add (no notice) or replace (with notice). onSave throws when the server refuses. */
export default function NoticeForm({ notice, onSave, onCancel }) {
  const [title, setTitle] = useState(notice?.title ?? '')
  const [body, setBody] = useState(notice?.body ?? '')
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setTried(true)
    if (!title.trim() || !body.trim()) return
    setSaving(true)
    setError(null)
    try {
      await onSave({ title: title.trim(), body: body.trim() })
    } catch (failure) {
      setError(failure.message)
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label={notice ? 'Replace notice' : 'Add notice'} className="mt-4 rounded-card border border-rule bg-surface p-5 shadow-card space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus error={tried && !title.trim() ? 'Enter a title.' : undefined} />
      <TextArea label="Text" value={body} onChange={(e) => setBody(e.target.value)} maxLength={600} error={tried && !body.trim() ? 'Enter the notice text.' : undefined} />
      <div className="flex gap-2">
        <Button type="submit" loading={saving} loadingText="Saving…">Save notice</Button>
        <Button variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </form>
  )
}
