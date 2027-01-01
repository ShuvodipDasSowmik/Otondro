import Pager from '../../components/Pager.jsx'
import { usePaged } from '../../hooks/usePaged.js'
import Icon from '../../components/Icon.jsx'
import { DocumentStatus, FraudMarker } from './DocumentBadges.jsx'
import { formatDate, humanize, issuerName, languageName, plural } from './format.js'

function meta(d) {
  const effective = formatDate(d.effective)
  return [
    issuerName(d.issuer),
    d.appliesToAll && 'city-wide',
    humanize(d.docType),
    languageName(d.language),
    effective && `effective ${effective}`,
    d.fraudRelated === false && 'not about fraud',
    plural(d.ruleCount, 'rule'),
    `used in ${plural(d.usedInDecisions, 'decision')}`,
  ].filter(Boolean).join(' · ')
}

export default function DocumentList({ documents, onOpen, resetKey }) {
  const page = usePaged(documents, undefined, resetKey)
  return (
    <>
    <ul className="divide-y divide-rule rounded-card border border-rule bg-surface shadow-card">
      {page.rows.map((d) => (
        <li key={d.id}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => onOpen(d.id)}
            className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-paper focus-visible:-outline-offset-2"
          >
            <Icon name="file" className="size-5 text-ink-muted" />
            <span className="min-w-0 flex-1 break-words">
              <span className="block font-medium"><span className="font-mono">{d.id}</span> · {d.title}</span>
              <span className="block text-sm text-ink-muted">{meta(d)}</span>
            </span>
            <span className="flex flex-wrap gap-1.5 max-sm:w-full max-sm:ps-8">
              {d.fraudRelated && <FraudMarker />}
              <DocumentStatus status={d.status} />
            </span>
          </button>
        </li>
      ))}
    </ul>
    <Pager label="Documents" {...page.pager} />
    </>
  )
}
