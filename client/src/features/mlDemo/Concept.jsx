import { useContext, useEffect, useId, useRef, useState } from 'react'
import { cx } from '../../components/cx.js'
import Button from '../../components/Button.jsx'
import Dialog from '../../components/Dialog.jsx'
import Icon from '../../components/Icon.jsx'
import { MlContext } from './context.js'
import { CONCEPTS } from './math.jsx'
import { STAGES } from './stages.js'

/** A copy of the shared tooltip, placed in viewport coordinates so it can never widen the page. */
function InfoTip({ name, text }) {
  const id = useId()
  const [at, setAt] = useState(null)
  const target = useRef(null)
  function place() {
    const box = target.current.getBoundingClientRect()
    const width = Math.min(256, document.documentElement.clientWidth - 16)
    const left = Math.max(8, Math.min(box.left, document.documentElement.clientWidth - width - 8))
    setAt({ left, width, ...(box.bottom > window.innerHeight - 110 ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }) })
  }
  function show(e) {
    target.current = e.currentTarget
    place()
  }
  const hide = () => setAt(null)
  useEffect(() => {
    if (!at) return
    window.addEventListener('scroll', place, true)
    return () => window.removeEventListener('scroll', place, true)
  }, [at])
  return (
    <>
      <button type="button" aria-label={`About ${name}`} aria-describedby={at ? id : undefined} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={show} onKeyDown={(e) => e.key === 'Escape' && hide()} className="inline-flex size-6 shrink-0 items-center justify-center rounded-pill text-ink-muted hover:bg-sunk hover:text-ink">
        <Icon name="info" />
      </button>
      {at && <span id={id} role="tooltip" style={at} className="fixed z-30 rounded-control bg-ink px-3 py-2 text-xs leading-relaxed font-normal text-on-ink shadow-pop">{text}</span>}
    </>
  )
}

/** The concepts used by a block: name, plain one-liner on ⓘ, and the formula behind a button. */
export function Concepts({ ids, className }) {
  const { openMath } = useContext(MlContext)
  return (
    <ul aria-label="Theory used here" className={cx('divide-y divide-rule border-y border-rule text-sm', className)}>
      {ids.map((id) => {
        const [name, tip] = CONCEPTS[id]
        return (
          <li key={id} className="flex flex-wrap items-center justify-between gap-x-3 py-1.5">
            <span className="inline-flex min-w-0 items-center gap-1">{name}<InfoTip name={name} text={tip} /></span>
            <button type="button" onClick={() => openMath(id)} aria-haspopup="dialog" className="ms-auto rounded-control py-1 font-medium text-primary underline-offset-4 hover:underline">
              Show the math<span className="sr-only"> for {name}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Marks a block with the workflow stages it shows; outlined and named when one of them is the chosen stage. */
export function Stage({ n, className, children }) {
  const { stage } = useContext(MlContext)
  const on = n.includes(stage)
  return (
    <div className={cx('min-w-0', on && 'rounded-card outline-2 outline-offset-4 outline-primary', className)}>
      {on && <p className="mb-2 inline-flex items-center gap-1.5 rounded-control bg-primary-tint px-2 py-0.5 text-xs font-medium text-primary"><Icon name="route" className="size-3.5" />Workflow stage {stage}: {STAGES[stage - 1].title}</p>}
      {children}
    </div>
  )
}

export function MathDialog({ id, onClose }) {
  const title = useId()
  const last = useRef(id)
  if (id) last.current = id
  const concept = CONCEPTS[last.current]
  const Body = concept?.[2]
  return (
    <Dialog open={Boolean(id)} onClose={onClose} aria-labelledby={title} className="m-auto w-[calc(100%-1rem)] max-w-lg max-h-[calc(100dvh-1rem)] rounded-card">
      {concept && (
        <div className="p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 id={title} className="font-display text-xl font-semibold text-balance">{concept[0]}</h2>
            <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close"><Icon name="x" /></Button>
          </div>
          <p className="mt-1 text-sm">{concept[1]}</p>
          <div className="mt-3 space-y-3 border-t border-rule pt-3 text-sm leading-relaxed text-ink-muted"><Body /></div>
          <p className="mt-4 flex gap-2 rounded-control bg-warning-tint px-3 py-2 text-xs text-warning"><Icon name="alert" className="size-3.5" />Illustration with sample data. No model has been trained on real reviews.</p>
        </div>
      )}
    </Dialog>
  )
}
