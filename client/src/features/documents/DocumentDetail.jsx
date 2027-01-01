import { useCallback, useState } from 'react'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import { useAsync } from '../../hooks/useAsync.js'
import { bankDocument } from '../../lib/api.js'
import { DocumentStatus, FraudMarker } from './DocumentBadges.jsx'
import { formatDate, humanize, issuerName, languageName, plural } from './format.js'
import RuleCard from './RuleCard.jsx'

// A long text opens shortened rather than in its own scroll box.
function FullText({ body }) {
  const [open, setOpen] = useState(false)
  const long = body.length > 1500
  return (
    <div className="mt-2 rounded-card border border-rule bg-paper p-3 text-sm">
      <p className="whitespace-pre-wrap break-words">{long && !open ? `${body.slice(0, 1200).trimEnd()}…` : body}</p>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="mt-2 rounded-control font-medium text-primary underline hover:no-underline">
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}

export default function DocumentDetail({ documentId }) {
  const load = useCallback(() => bankDocument(documentId), [documentId])
  const { data, error, loading, reload } = useAsync(load)

  if (error?.status === 404) {
    return <EmptyState icon="file" title="Document not found" body="It doesn't exist, or it belongs to another bank." />
  }
  if (error) {
    return <ErrorState title="Couldn't load this document" body={error.message} onRetry={reload} retrying={loading} />
  }
  if (!data) return <Skeleton />

  const { document: doc, rules } = data
  const facts = [
    ['Issuer', issuerName(doc.issuer)],
    ['Applies to', doc.appliesToAll ? 'All banks' : doc.bankId],
    ['Type', humanize(doc.docType)],
    ['Language', languageName(doc.language)],
    ['Issued', formatDate(doc.issued)],
    ['Effective', formatDate(doc.effective)],
    ['Replaces', doc.replaces],
    ['Topics', doc.topics?.map(humanize).join(', ')],
    ['Text read by', doc.extractedVia && { text: 'Document text', pdf_text_layer: 'PDF text layer', llm: 'AI, from a scanned PDF' }[doc.extractedVia]],
    ['Used in', plural(doc.usedInDecisions, 'decision')],
  ].filter(([, value]) => value)

  return (
    <div className="break-words">
      <h3 className="font-semibold">{doc.title}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <DocumentStatus status={doc.status} />
        {doc.fraudRelated && <FraudMarker />}
      </div>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {doc.summary && (
        <>
          <h4 className="mt-6 font-semibold">Summary</h4>
          <p className="mt-1 text-sm">{doc.summary}</p>
        </>
      )}

      <h4 className="mt-6 font-semibold">Full text</h4>
      {doc.body ? (
        <FullText key={doc.id} body={doc.body} />
      ) : (
        <p className="mt-1 text-sm text-ink-muted">The text of this document hasn't been read yet.</p>
      )}

      <h4 className="mt-6 font-semibold">Rules ({rules.length})</h4>
      {rules.length > 0 ? (
        <ul className="mt-2 space-y-3">
          {rules.map((r) => <RuleCard key={r.id} rule={r} />)}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-ink-muted">No rules were taken from this document.</p>
      )}
    </div>
  )
}
