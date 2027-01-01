import { Link } from 'react-router-dom'
import { cx } from '../../components/cx.js'
import Icon from '../../components/Icon.jsx'
import { bnProps, outcomeInfo } from './format.js'

export const pillClass = 'inline-flex items-center gap-1 h-6 px-2 rounded-pill text-xs font-medium whitespace-nowrap'

export function OutcomePill({ item }) {
  const { label, icon, pill } = outcomeInfo(item)
  return <span className={cx(pillClass, pill)}><Icon name={icon} className="size-3.5" />{label}</span>
}

/** The one motion moment. Keyed by label so it presses in again only when the decision changes. */
export function DecisionStamp({ item }) {
  const { label, icon, stamp } = outcomeInfo(item)
  if (!stamp) return <OutcomePill item={item} />
  return (
    <span key={label} className={cx('animate-stamp inline-flex items-center gap-2 rounded-control border-2 px-3 py-1.5 font-display text-lg font-bold tracking-wide uppercase shadow-stamp', stamp)}>
      <Icon name={icon} className="size-5" />{label}
    </span>
  )
}

const flagPills = {
  urgent: ['bg-danger-tint text-danger', 'alert', 'Urgent'],
  unsure: ['bg-warning-tint text-warning', 'help', 'Unsure'],
  linked: ['bg-sunk text-ink', 'link', 'Linked'],
}

export function FlagPills({ flags = [] }) {
  return flags.filter((f) => flagPills[f]).map((f) => {
    const [tone, icon, label] = flagPills[f]
    return <span key={f} className={cx(pillClass, tone)}><Icon name={icon} className="size-3.5" />{label}</span>
  })
}

export function SourceCitation({ documentId }) {
  return (
    <Link to={`/bank/documents?doc=${encodeURIComponent(documentId)}`} className="inline-flex max-w-full items-center gap-1.5 h-7 px-2 rounded-control border border-rule-strong bg-paper text-xs hover:bg-sunk">
      <Icon name="book" className="size-3.5 text-ink-muted" />
      <span className="truncate font-mono">{documentId}</span>
    </Link>
  )
}

/** onOpen(id) returns a handler when that evidence can be shown on the case, otherwise nothing. */
export function Evidence({ ids = [], documentId, onOpen }) {
  if (!documentId && ids.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2">
      {documentId && <SourceCitation documentId={documentId} />}
      {ids.map((evidenceId) => {
        const open = onOpen?.(evidenceId)
        const chip = 'inline-flex items-center min-h-7 px-2 rounded-control text-xs font-mono break-all'
        return open
          ? <button key={evidenceId} type="button" onClick={open} className={cx(chip, 'border border-rule-strong underline hover:bg-sunk')}>{evidenceId}</button>
          : <span key={evidenceId} className={cx(chip, 'bg-sunk')}>{evidenceId}</span>
      })}
    </div>
  )
}

export function UncertaintyNote({ items }) {
  return (
    <div className="rounded-card border border-warning/30 bg-warning-tint p-4 text-sm text-warning break-words">
      <p className="flex items-center gap-2 font-semibold"><Icon name="help" />Unsure</p>
      {items?.length ? (
        <ul className="mt-1 space-y-1">{items.map((text, i) => <li key={i} {...bnProps(text)}>{text}</li>)}</ul>
      ) : (
        <p className="mt-1">The system was not sure about this step.</p>
      )}
    </div>
  )
}

export function InjectionFlag({ snippets }) {
  return (
    <div className="rounded-card border border-danger/30 bg-danger-tint p-4 text-sm text-danger">
      <p className="flex items-center gap-2 font-semibold"><Icon name="shield" />Ignored an instruction hidden in the text</p>
      {snippets.map((text, i) => <p key={i} className="mt-1 font-mono text-xs break-words">“{text}”</p>)}
    </div>
  )
}

const via = { pdf_text_layer: 'PDF text', tesseract: 'Scan · OCR', llm: 'Scan · read by AI' }

export function AttachmentChip({ file }) {
  const notes = [
    file.pages && `${file.pages} ${file.pages === 1 ? 'page' : 'pages'}`,
    file.via && (via[file.via] ?? file.via),
    typeof file.confidence === 'number' && `${Math.round(file.confidence <= 1 ? file.confidence * 100 : file.confidence)}% confidence`,
  ].filter(Boolean)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-rule bg-surface px-3 py-2.5 text-sm">
      <Icon name="file" className="size-5 text-ink-muted" />
      <span className="min-w-0 flex-1 truncate">{file.name ?? file.id ?? 'Attachment'}</span>
      {notes.length > 0 && <span className="text-ink-muted">{notes.join(' · ')}</span>}
    </div>
  )
}

export function Reply({ text, title }) {
  return (
    <div className="rounded-card border border-ai/25 bg-ai-tint p-5">
      <p className="flex items-center gap-2 text-sm font-medium text-ai">
        <Icon name="sparkle" />{title}
      </p>
      <p className="mt-2 leading-[1.7] whitespace-pre-wrap break-words" {...bnProps(text)}>{text}</p>
    </div>
  )
}
