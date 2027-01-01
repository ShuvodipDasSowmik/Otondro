import { useId } from 'react'
import Dialog from './Dialog.jsx'

export default function Modal({ open, onClose, title, actions, children }) {
  const id = useId()
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby={id} className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-card">
      <div className="p-5">
        <h2 id={id} className="font-display text-xl font-semibold">{title}</h2>
        <div className="mt-2 text-sm text-ink-muted">{children}</div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">{actions}</div>
      </div>
    </Dialog>
  )
}
