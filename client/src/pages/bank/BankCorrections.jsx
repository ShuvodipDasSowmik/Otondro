import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { cx } from '../../components/cx.js'
import DiagramInfo from '../../components/DiagramInfo.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import ErrorState from '../../components/ErrorState.jsx'
import Icon from '../../components/Icon.jsx'
import Pager from '../../components/Pager.jsx'
import Skeleton from '../../components/Skeleton.jsx'
import { pillClass } from '../../features/cases/CaseParts.jsx'
import { bnProps, caseRef } from '../../features/cases/format.js'
import { effects, isMigrationPending, MIGRATION_BODY, MIGRATION_TITLE, reasonLabels, shouldHaveLabels } from '../../features/corrections/labels.js'
import TargetProgress from '../../features/corrections/TargetProgress.jsx'
import { correctionFlow } from '../../features/diagrams/bankDiagrams.js'
import { formatDate, humanize, plural } from '../../features/documents/format.js'
import { PAGE_SIZE, usePaged } from '../../hooks/usePaged.js'
import { useAsync } from '../../hooks/useAsync.js'
import { bankCorrections, bankReviewSummary } from '../../lib/api.js'

function Summary({ summary }) {
  const { data, error, loading, reload } = summary
  if (!data) {
    if (error) return <ErrorState className="mt-6" title="Couldn't load the review counts" body={error.message} onRetry={reload} retrying={loading} />
    return <Skeleton className="mt-6" />
  }
  const facts = [['AI decisions', data.decisions], ['Correct', data.correct], ['Wrong', data.wrong], ['Not reviewed', data.notReviewed]]
  return (
    <section aria-label="Reviews so far" className="mt-6 rounded-card border border-rule bg-surface p-5 shadow-card">
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="mt-0.5 font-mono text-xl font-medium tabular-nums">{value.toLocaleString('en-IN')}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-ink-muted">Not reviewed is never counted as correct.</p>
      <div className="mt-4 border-t border-rule pt-4"><TargetProgress counts={data} targets={data.targets} /></div>
    </section>
  )
}

function Correction({ item, current }) {
  const [effectLabel, icon, tone, meaning] = effects[item.effect] ?? effects.NOTE
  const title = item.caseTitle || 'Case'
  return (
    <li id={item.id} tabIndex={-1} className={cx('scroll-mt-20 rounded-card border bg-surface p-4 text-sm shadow-card break-words sm:p-5', current ? 'border-primary ring-2 ring-primary' : 'border-rule')}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-base font-semibold">{reasonLabels[item.reasonCode] ?? item.reasonCode}</h2>
        <span className={cx(pillClass, tone)}><Icon name={icon} className="size-3.5" />{effectLabel}</span>
        {item.stale && <span className={cx(pillClass, 'border border-dashed border-rule-strong text-ink-muted')}><Icon name="pause" className="size-3.5" />Stale</span>}
      </div>
      <p className="mt-1 text-ink-muted">
        Decision: {/^[A-Z_]+$/.test(item.decision) ? humanize(item.decision) : item.decision}. Should have: {shouldHaveLabels[item.shouldHave] ?? item.shouldHave}.
      </p>
      <p className="mt-2 max-w-[68ch] leading-relaxed" {...bnProps(item.reason)}>{item.reason}</p>
      <p className="mt-2 max-w-[68ch] text-ink-muted">
        {item.stale
          ? <>Not applied any more: the document it relied on{item.documentId && <> (<span className="font-mono">{item.documentId}</span>)</>} was replaced or withdrawn.</>
          : meaning}
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule pt-3 text-ink-muted">
        <Link to={`/bank/cases/${item.caseId}`} className="inline-flex min-w-0 items-center gap-1.5 text-primary underline">
          <Icon name="file" className="size-3.5" />
          <span {...bnProps(title)}><span className="font-mono">{caseRef({ id: item.caseId, cityCaseId: item.cityCaseId })}</span> · {title}</span>
        </Link>
        <span className="tabular-nums">Applied {plural(item.appliedCount, 'time')}</span>
        <span>Created {formatDate(item.createdAt)}</span>
      </p>
    </li>
  )
}

function CorrectionList({ items, target }) {
  const at = items.findIndex((c) => c.id === target)
  const page = usePaged(items, PAGE_SIZE, target, Math.max(0, Math.floor(at / PAGE_SIZE)))

  // The list arrives after the page, so the browser cannot scroll to the link's target itself.
  useEffect(() => {
    const el = target && document.getElementById(target)
    if (el) { el.scrollIntoView(); el.focus({ preventScroll: true }) }
  }, [target])

  return (
    <>
      {target && at < 0 && <p className="mb-3 text-sm text-ink-muted">The linked correction is no longer in this list.</p>}
      <ul aria-label="Corrections, newest first" className="space-y-4">
        {page.rows.map((item) => <Correction key={item.id} item={item} current={item.id === target} />)}
      </ul>
      <Pager label="Corrections" {...page.pager} />
    </>
  )
}

export default function BankCorrections() {
  const list = useAsync(bankCorrections)
  const summary = useAsync(bankReviewSummary)
  const { hash } = useLocation()
  const target = hash.slice(1)
  const items = list.data?.corrections

  const pending = isMigrationPending(list.error) || isMigrationPending(summary.error)

  return (
    <>
      <div className="flex items-center gap-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">Corrections</h1>
        <DiagramInfo diagram={correctionFlow} />
      </div>
      <p className="mt-2 max-w-[62ch] text-ink-muted">What your officers marked wrong. Later similar cases of your bank use it as guidance; it never permits a freeze the bank’s rules don’t.</p>
      {pending ? (
        <EmptyState className="mt-6" icon="clock" title={MIGRATION_TITLE} body={MIGRATION_BODY} />
      ) : (
        <>
          <Summary summary={summary} />
          <div className="mt-6">
            {!items && list.error && <ErrorState title="Couldn't load corrections" body={list.error.message} onRetry={list.reload} retrying={list.loading} />}
            {!items && !list.error && <Skeleton />}
            {items?.length === 0 && (
              <EmptyState icon="undo" title="No corrections yet" body="Mark a decision as wrong in a case timeline, and later similar cases will use it." />
            )}
            {items?.length > 0 && <CorrectionList items={items} target={target} />}
          </div>
        </>
      )}
    </>
  )
}
