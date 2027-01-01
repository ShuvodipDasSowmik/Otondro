import { useId } from 'react'
import Dialog from './Dialog.jsx'
import IconButton from './IconButton.jsx'

export default function Drawer({ open, onClose, title, footer, children }) {
  const id = useId()
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby={id} className="ms-auto me-0 my-0 h-full max-h-none w-full max-w-md">
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 px-5 h-14 border-b border-rule">
          <h2 id={id} className="font-display text-lg font-semibold">{title}</h2>
          <IconButton icon="x" label="Close" onClick={onClose} className="ms-auto" />
        </div>
        <div className="p-5 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-rule flex justify-end gap-2">{footer}</div>}
      </div>
    </Dialog>
  )
}
