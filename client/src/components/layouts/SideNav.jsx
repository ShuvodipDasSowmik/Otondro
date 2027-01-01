import { Fragment } from 'react'
import { NavLink } from 'react-router-dom'
import Icon from '../Icon.jsx'
import IconButton from '../IconButton.jsx'
import ThemeSwitch from '../ThemeSwitch.jsx'

/** items: [{ to, icon, label, badge?, group? }]. `group` starts a labelled section. */
export default function SideNav({ open, onClose, items, context, person, detail, onSignOut, signingOut }) {
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-ink/40 lg:hidden" onClick={onClose} />}
      <aside className={`fixed inset-y-0 start-0 z-40 w-64 shrink-0 flex flex-col overflow-y-auto bg-surface border-e border-rule p-3 text-sm transition-[translate,visibility] lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? 'translate-x-0 shadow-pop lg:shadow-none' : '-translate-x-full max-lg:invisible'}`}>
        <div className="flex items-center gap-2 h-12 px-2">
          <span className="inline-flex size-8 items-center justify-center rounded-control bg-primary text-on-primary"><Icon name="hourglass" /></span>
          <span className="font-display font-semibold">Golden Hour</span>
          <IconButton icon="x" label="Close menu" onClick={onClose} className="lg:hidden ms-auto" />
        </div>
        {context}
        <nav className="mt-3 space-y-0.5">
          {items.map((item) => (
            <Fragment key={item.to}>
            {item.group && <p className="px-2.5 pt-4 pb-1 text-xs text-ink-faint">{item.group}</p>}
            <NavLink
              to={item.to}
              onClick={onClose}
              className="flex items-center gap-3 h-10 px-2.5 rounded-control text-ink-muted hover:bg-sunk focus-visible:-outline-offset-2 aria-[current=page]:bg-primary-tint aria-[current=page]:text-primary aria-[current=page]:font-medium"
            >
              <Icon name={item.icon} />{item.label}
              {item.badge && <span className="ms-auto text-xs tabular-nums">{item.badge}</span>}
            </NavLink>
            </Fragment>
          ))}
        </nav>
        {/* Desk light, then the signed-in person and Sign out, pinned to the bottom of the sidebar. */}
        <div className="mt-auto pt-6">
          <ThemeSwitch />
        </div>
        <div className="mt-3 border-t border-rule pt-3 px-2.5">
          <p className="font-medium break-words">{person}</p>
          {detail && <p className="text-ink-muted break-words">{detail}</p>}
          <button type="button" onClick={onSignOut} disabled={signingOut} className="mt-2 inline-flex items-center gap-2 text-ink-muted hover:text-ink disabled:cursor-progress">
            <Icon name={signingOut ? 'spinner' : 'logout'} className={signingOut ? 'size-4 animate-spin' : 'size-4'} />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </aside>
    </>
  )
}
