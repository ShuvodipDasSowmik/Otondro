import { cx } from '../../components/cx.js'
import EmptyState from '../../components/EmptyState.jsx'
import Icon from '../../components/Icon.jsx'
import { formatTaka, issuerName } from '../documents/format.js'
import { cityTime } from './format.js'

/** Consecutive hops that pass the money on form one chain; anything else starts a new one. */
function chainsOf(hops) {
  const chains = []
  for (const hop of hops) {
    const chain = chains.at(-1)
    if (chain && chain.at(-1).to === hop.from) chain.push(hop)
    else chains.push([hop])
  }
  return chains
}

const gone = ['LAPSED', 'RELEASED', 'REJECTED']

function Node({ bank, account, yours, hop, freezes }) {
  // The first node has no incoming hop: it is where the money left from.
  const held = hop?.frozen ? freezes.filter((f) => f.accountId === account && !gone.includes(f.status)) : []
  const heldAmount = held.reduce((sum, f) => sum + f.amount, 0)
  const temporary = held.length > 0 && held.every((f) => f.kind === 'TEMPORARY')
  return (
    <div className={cx('rounded-card p-4 md:min-w-0 md:flex-1', hop?.frozen ? 'border-2 border-freeze bg-freeze-tint' : 'border border-rule bg-surface shadow-card')}>
      <p className={cx('text-sm', hop?.frozen ? 'text-freeze' : 'text-ink-muted')}>{issuerName(bank) ?? 'Unknown bank'}{yours && ' · your bank'}</p>
      <p className="font-mono break-all">
        {account.includes('•') && <Icon name="eye-off" className="inline size-4 me-1 text-ink-muted" />}
        {account}
      </p>
      {hop?.frozen ? (
        <p className="mt-1 flex items-center gap-1 font-mono tabular-nums text-freeze">
          <Icon name="lock" className="size-3.5" />
          {heldAmount ? `${formatTaka(heldAmount)} ${temporary ? 'temporary' : 'frozen'}` : 'frozen'}
        </p>
      ) : null}
      {hop?.otherCases > 0 && (
        <p className="mt-1 flex items-center gap-1 text-sm"><Icon name="link" className="size-3.5" />Also in {hop.otherCases} other {hop.otherCases === 1 ? 'case' : 'cases'}</p>
      )}
    </div>
  )
}

export default function MoneyMap({ trail, freezes, bankId }) {
  if (!trail?.hops?.length) {
    return <EmptyState icon="route" title="No money trail yet" body="It appears once the system has traced a transfer for this case." />
  }
  return (
    <div className="space-y-6">
      {chainsOf(trail.hops).map((chain, c) => {
        // Up to three accounts fit side by side; a longer trail reads top to bottom.
        const row = chain.length <= 2
        return (
        <div key={c} className={cx('flex flex-col gap-3', row && 'md:flex-row md:items-stretch')}>
          <Node bank={chain[0].fromBank} account={chain[0].from} yours={chain[0].fromBank === bankId} freezes={freezes} />
          {chain.map((hop) => (
            <div key={hop.ref} className="contents">
              <div className={cx('flex items-center justify-center gap-1 px-1 text-xs text-ink-muted', row && 'md:flex-col')}>
                <Icon name="arrow-r" className={cx('size-5 rotate-90', row && 'md:rotate-0')} />
                <span className="font-mono">{hop.ref}</span>
                <span className="font-mono tabular-nums text-ink">{formatTaka(hop.amount)}</span>
                {hop.at && <span className="font-mono tabular-nums">{cityTime(hop.at)}</span>}
              </div>
              <Node bank={hop.toBank} account={hop.to} yours={hop.toBank === bankId} hop={hop} freezes={freezes} />
            </div>
          ))}
        </div>
        )
      })}
    </div>
  )
}
