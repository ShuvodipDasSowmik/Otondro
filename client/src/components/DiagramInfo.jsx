import { useId, useState } from 'react'
import Diagram from './Diagram.jsx'
import Dialog from './Dialog.jsx'
import Icon from './Icon.jsx'
import IconButton from './IconButton.jsx'

/** An "i" button that opens a modal with one simple diagram. diagram: { title, nodes, edges } */
export default function DiagramInfo({ diagram, className = '' }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const name = `Diagram: ${diagram.title}`
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={name} title={name} aria-haspopup="dialog"
        className={`inline-grid size-7 shrink-0 cursor-pointer place-items-center rounded-full align-middle text-ink-muted hover:bg-sunk hover:text-ink ${className}`}>
        <Icon name="info" className="size-[18px]" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} aria-labelledby={id}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-6xl rounded-card font-sans text-base font-normal tracking-normal">
        <div className="p-5 sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-4">
            <h2 id={id} className="font-display text-xl font-semibold">{diagram.title}</h2>
            <IconButton icon="x" label="Close" onClick={() => setOpen(false)} />
          </div>
          <Diagram {...diagram} />
        </div>
      </Dialog>
    </>
  )
}
