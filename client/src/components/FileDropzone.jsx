import { useState } from 'react'
import { cx } from './cx.js'
import Icon from './Icon.jsx'
import IconButton from './IconButton.jsx'

const MAX_BYTES = 10 * 1024 * 1024

export default function FileDropzone({ file, onChange, disabled }) {
  const [over, setOver] = useState(false)
  const [error, setError] = useState('')

  function pick(next) {
    if (!next) return
    if (next.type !== 'application/pdf') return setError('Choose a PDF file.')
    if (next.size > MAX_BYTES) return setError('That file is larger than 10 MB.')
    setError('')
    onChange(next)
  }

  return (
    <div>
      <label
        onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) pick(e.dataTransfer.files[0]) }}
        className={cx(
          'flex flex-col items-center justify-center gap-2 rounded-card border border-dashed px-4 py-6 text-center text-sm transition-colors focus-within:outline-2 focus-within:outline-focus',
          over ? 'border-primary bg-primary-tint text-primary' : 'border-rule-strong bg-surface',
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-sunk',
        )}
      >
        <Icon name="upload" className={cx('size-6', !over && 'text-ink-muted')} />
        {over ? <span className="font-medium">Drop to attach</span> : (
          <>
            <span><span className="font-medium text-primary">Choose a PDF</span> or drop it here</span>
            <span className="text-ink-muted">PDF, up to 10 MB</span>
          </>
        )}
        <input type="file" accept="application/pdf" disabled={disabled} className="sr-only" onChange={(e) => { pick(e.target.files[0]); e.target.value = '' }} />
      </label>
      {error && <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm text-danger"><Icon name="alert" />{error}</p>}
      {file && (
        <div className="mt-3 flex items-center gap-3 rounded-card border border-rule bg-surface px-3 py-2.5 text-sm">
          <Icon name="file" className="size-5 text-ink-muted" />
          <span className="truncate">{file.name}</span>
          <span className="ms-auto text-ink-muted tabular-nums whitespace-nowrap">{Math.ceil(file.size / 1024)} KB</span>
          <IconButton icon="x" label="Remove file" disabled={disabled} onClick={() => onChange(null)} className="size-8" />
        </div>
      )}
    </div>
  )
}
