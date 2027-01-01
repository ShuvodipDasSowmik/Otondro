import Icon from '../../components/Icon.jsx'
import { humanize, issuerName } from '../documents/format.js'
import { localTime } from './format.js'

const SHOWN = 5
const isSoft = (kind) => /llm|rate_limit|doc_sync/.test(kind)
const kindName = (kind) => humanize(kind).replace(/^Llm\b/, 'LLM').replace(/^Ml\b/, 'ML')

// One entry per kind of failure, the one that failed most recently first. The list arrives newest first.
function byKind(failures) {
  const groups = new Map()
  for (const f of failures) groups.set(f.kind, [...(groups.get(f.kind) ?? []), f])
  return [...groups]
}

/** What is broken right now, one line per kind however often it repeats. */
export default function FailingNow({ failures }) {
  const groups = byKind(failures)
  return (
    <section aria-labelledby="failing-now" className="mt-6 rounded-card border border-rule bg-surface text-sm shadow-card">
      <h2 id="failing-now" className="flex flex-wrap items-baseline gap-x-2 px-4 py-3">
        <span className="font-display text-xl font-semibold">Failing now</span>
        <span className="tabular-nums text-ink-muted">{failures.length === 0 ? 'Nothing is failing.' : failures.length}</span>
      </h2>
      {groups.length > 0 && (
        <ul className="divide-y divide-rule border-t border-rule">
          {groups.map(([kind, list]) => {
            const banks = [...new Set(list.map((f) => f.bankId).filter(Boolean))].map(issuerName)
            return (
              <li key={kind}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 focus-visible:-outline-offset-2 hover:bg-paper [&::-webkit-details-marker]:hidden">
                    <Icon name="alert" className={`size-4 ${isSoft(kind) ? 'text-warning' : 'text-danger'}`} />
                    <span className="font-medium">{kindName(kind)}</span>
                    <span className="font-mono tabular-nums">×{list.length}</span>
                    <span className="min-w-0 break-words text-ink-muted">{banks.join(', ')}</span>
                    <span className="ms-auto inline-flex items-center gap-1 text-ink-muted">
                      latest {localTime(list[0].since)}<Icon name="chev-d" className="size-4 group-open:rotate-180" />
                    </span>
                  </summary>
                  <ul className="space-y-2 px-4 pb-3 ps-11 break-words">
                    {list.slice(0, SHOWN).map((f) => (
                      <li key={f.id}>
                        <span className="text-ink-muted">{[localTime(f.since), f.bankId && issuerName(f.bankId), f.runId].filter(Boolean).join(' · ')}</span>
                        {f.detail && <span className="block">{f.detail}</span>}
                      </li>
                    ))}
                    {list.length > SHOWN && <li className="text-ink-muted">{list.length - SHOWN} older of this kind are not shown. See the failure log below.</li>}
                  </ul>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
