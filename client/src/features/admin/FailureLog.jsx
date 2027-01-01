import Pager from '../../components/Pager.jsx'
import { usePaged } from '../../hooks/usePaged.js'
import { cityTime } from '../cases/format.js'
import { humanize, issuerName } from '../documents/format.js'
import { localTime } from './format.js'

export const failureTitle = (f) => `${humanize(f.kind).replace(/^Llm\b/, 'LLM').replace(/^Ml\b/, 'ML')}${f.bankId ? ` · ${issuerName(f.bankId)}` : ''}`

/** The reference's failure log: city time, what failed, and whether it recovered. */
export default function FailureLog({ failures, runId }) {
  const page = usePaged(failures, 10)
  return (
    <section className="mt-10">
      <h2 className="font-display text-xl font-semibold">Failure log{runId ? `, ${runId}` : ''}</h2>
      <p className="mt-1 text-sm text-ink-muted">Newest first. Phone numbers are masked before anything is written to logs.</p>
      {failures.length === 0 ? (
        <p className="mt-3 rounded-card border border-dashed border-rule-strong bg-surface px-4 py-6 text-center text-sm text-ink-muted">No failures recorded.</p>
      ) : (
        <ul className="mt-3 divide-y divide-rule rounded-card border border-rule bg-surface shadow-card text-sm">
          {page.rows.map((f) => (
            <li key={f.id} className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-3">
              <span className="font-mono tabular-nums text-ink-muted" title={localTime(f.since)}>{cityTime(f.cityAt) ?? localTime(f.since)}</span>
              <span className="font-medium">{failureTitle(f)}</span>
              {f.detail && <span className="text-ink-muted min-w-0 break-words">{f.detail}</span>}
              <span className={`ms-auto ${f.recovered ? 'text-success' : 'text-danger'}`} title={f.recoveredAt ? localTime(f.recoveredAt) : undefined}>
                {f.recovered ? 'Recovered' : 'Not recovered'}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Pager label="Failure log" {...page.pager} />
    </section>
  )
}
