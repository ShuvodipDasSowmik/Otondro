import { useEffect, useRef } from 'react'

/** Native modal dialog: focus trap, Escape and focus return come from the browser. */
export default function Dialog({ open, onClose, className, children, ...props }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      className={`bg-surface text-ink shadow-pop backdrop:bg-ink/40 ${className}`}
      {...props}
    >
      {open && children}
    </dialog>
  )
}
