import { useEffect, useRef, useState } from 'react'
import Alert from '../../components/Alert.jsx'
import Button from '../../components/Button.jsx'
import Icon from '../../components/Icon.jsx'
import SelectField from '../../components/SelectField.jsx'
import TextArea from '../../components/TextArea.jsx'
import { useToast } from '../../components/Toast.jsx'
import { reviewDecision } from '../../lib/api.js'
import { isMigrationPending, MIGRATION_TITLE, reasonLabels, shouldHaveLabels } from './labels.js'

const options = (labels) => Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)

/** Officer review of one AI decision. Optional: nothing on the case ever waits for it. */
export default function ReviewControl({ caseId, step, onSaved }) {
  const toast = useToast()
  const review = step.review
  const [mode, setMode] = useState(null) // null | 'choose' | 'wrong'
  const [form, setForm] = useState({ reasonCode: '', shouldHave: '', note: '' })
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(null) // the verdict being saved
  const [failure, setFailure] = useState(null)
  const root = useRef(null)
  const wasOpen = useRef(false)

  // Closing a form hands the keyboard back to where it was opened.
  useEffect(() => {
    if (wasOpen.current && !mode) root.current?.querySelector('button')?.focus()
    wasOpen.current = Boolean(mode)
  }, [mode])

  if (!review || (!review.verdict && !review.reviewable)) return null

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const close = () => { setMode(null); setTried(false); setFailure(null) }
  const openWrong = () => {
    setForm({ reasonCode: review.reasonCode ?? '', shouldHave: review.shouldHave ?? '', note: review.note ?? '' })
    setFailure(null)
    setMode('wrong')
  }

  async function save(body) {
    setSaving(body.verdict)
    setFailure(null)
    try {
      const { correction } = await reviewDecision(caseId, step.id, body)
      await onSaved()
      close()
      toast(!correction ? 'Marked correct.' : correction.effect === 'NOTE' ? 'Saved. It will be shown on similar cases.' : 'Saved. Later similar cases will use it.')
    } catch (error) {
      const message = isMigrationPending(error) ? `${MIGRATION_TITLE}.` : error.message
      setFailure(message)
      // Another bank got there first, or the decision is gone: show what is true now.
      if (error.status === 409 || error.status === 404) {
        toast(message, 'error')
        await onSaved()
      }
    } finally {
      setSaving(null)
    }
  }

  function submit(e) {
    e.preventDefault()
    setTried(true)
    if (!form.reasonCode || !form.shouldHave) return
    save({ verdict: 'WRONG', reasonCode: form.reasonCode, shouldHave: form.shouldHave, note: form.note.trim() || undefined })
  }

  const alert = failure && <Alert tone="danger">{failure}</Alert>

  return (
    <div ref={root} className="text-sm">
      {mode === 'wrong' ? (
        <form onSubmit={submit} noValidate onKeyDown={(e) => e.key === 'Escape' && close()} aria-label="What was wrong with this decision" className="space-y-4 rounded-card border border-rule-strong bg-surface p-4">
          <p className="font-medium">What was wrong with this decision?</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Reason" autoFocus required value={form.reasonCode} onChange={set('reasonCode')} error={tried && !form.reasonCode ? 'Choose a reason.' : undefined}>
              <option value="" disabled>Choose…</option>
              {options(reasonLabels)}
            </SelectField>
            <SelectField label="What should have happened" required value={form.shouldHave} onChange={set('shouldHave')} error={tried && !form.shouldHave ? 'Choose what should have happened.' : undefined}>
              <option value="" disabled>Choose…</option>
              {options(shouldHaveLabels)}
            </SelectField>
          </div>
          <div>
            <TextArea label="Note (optional)" maxLength={500} value={form.note} onChange={set('note')} />
            <p className="mt-1 text-xs text-ink-muted">Don’t name people or accounts. Corrections can guide other cases of your bank.</p>
          </div>
          {alert}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={close}>Cancel</Button>
            <Button type="submit" size="sm" loading={saving === 'WRONG'} loadingText="Saving…">Save correction</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {review.verdict && mode !== 'choose' ? (
              <>
                <p className="flex items-center gap-1.5 font-medium">
                  <Icon name={review.verdict === 'CORRECT' ? 'check' : 'x'} className={review.verdict === 'CORRECT' ? 'size-4 text-success' : 'size-4 text-danger'} />
                  {review.verdict === 'CORRECT' ? 'Marked correct by your bank' : `Marked wrong: ${reasonLabels[review.reasonCode] ?? review.reasonCode}`}
                </p>
                {review.reviewable && <Button variant="ghost" size="sm" onClick={() => setMode('choose')}>Change<span className="sr-only"> review</span></Button>}
              </>
            ) : (
              <div role="group" aria-label="Review this decision" className="flex flex-wrap items-center gap-2">
                <span className="me-1 text-ink-muted">Was this right?</span>
                <Button variant="secondary" size="sm" autoFocus={mode === 'choose'} loading={saving === 'CORRECT'} loadingText="Saving…" onClick={() => save({ verdict: 'CORRECT' })}>
                  <Icon name="check" />Correct
                </Button>
                <Button variant="secondary" size="sm" disabled={Boolean(saving)} onClick={openWrong}><Icon name="x" />Wrong</Button>
                {mode === 'choose' && <Button variant="ghost" size="sm" onClick={close}>Cancel</Button>}
              </div>
            )}
          </div>
          {review.verdict === 'WRONG' && mode !== 'choose' && (
            <p className="max-w-[62ch] break-words text-ink-muted">
              Should have: {shouldHaveLabels[review.shouldHave] ?? review.shouldHave}.{review.note && ` Note: ${review.note}`}
            </p>
          )}
          {alert}
        </div>
      )}
    </div>
  )
}
