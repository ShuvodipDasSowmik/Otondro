import { useId } from 'react'

export default function Tooltip({ text, children }) {
  const id = useId()
  return (
    <span tabIndex={0} aria-describedby={id} className="group relative inline-flex items-center gap-1.5 rounded-control">
      {children}
      <span id={id} role="tooltip" className="invisible group-hover:visible group-focus-within:visible absolute start-0 top-full z-10 mt-2 w-64 rounded-control bg-ink px-3 py-2 font-sans text-xs leading-relaxed text-on-ink shadow-pop">
        {text}
      </span>
    </span>
  )
}
