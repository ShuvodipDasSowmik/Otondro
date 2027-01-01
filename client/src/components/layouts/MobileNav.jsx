import IconButton from '../IconButton.jsx'

export default function MobileNav({ title, onOpen, open, children }) {
  return (
    <header className="lg:hidden flex items-center gap-2 h-14 px-3 border-b border-rule bg-surface">
      <IconButton icon="menu" label="Open menu" aria-expanded={open} onClick={onOpen} className="size-10 text-ink" />
      <span className="font-display font-semibold">{title}</span>
      {children}
    </header>
  )
}
