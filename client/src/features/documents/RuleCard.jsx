import { conditionText, formatTaka, humanize } from './format.js'

export default function RuleCard({ rule }) {
  const facts = [
    ['Channel', rule.channel && humanize(rule.channel)],
    ...Object.entries(rule.conditions ?? {}).map(([k, v]) => [humanize(k), conditionText(v)]),
    ['Amount limit', rule.amountMax != null && formatTaka(rule.amountMax)],
    ['Approval above', rule.approvalAbove != null && formatTaka(rule.approvalAbove)],
    ['Time window', rule.timeWindow],
  ].filter(([, value]) => value)
  const evidence = rule.evidenceRequired ?? []

  return (
    <li className="rounded-card border border-rule bg-surface p-4 shadow-card text-sm break-words">
      <p className="font-medium">{humanize(rule.topic)}</p>
      <p className="font-mono text-xs text-ink-muted">{rule.action}</p>
      {rule.summary && <p className="mt-2">{rule.summary}</p>}
      {facts.length > 0 && (
        <dl className="mt-3 space-y-1.5">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="inline text-ink-muted">{label}: </dt>
              <dd className="inline">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {evidence.length > 0 && (
        <>
          <p className="mt-3 text-ink-muted">Evidence required</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {evidence.map((e) => (
              <li key={e} className="inline-flex items-center min-h-6 px-2 py-0.5 rounded-pill bg-sunk text-xs font-medium">{humanize(e)}</li>
            ))}
          </ul>
        </>
      )}
      {rule.quote && (
        <blockquote className="mt-3 rounded-control border border-rule-strong bg-paper px-3 py-2 whitespace-pre-line">{rule.quote}</blockquote>
      )}
    </li>
  )
}
