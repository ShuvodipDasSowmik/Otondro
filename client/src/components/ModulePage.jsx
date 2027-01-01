import EmptyState from './EmptyState.jsx'

/** A screen whose data arrives with a later module. */
export default function ModulePage({ title, what, icon }) {
  return (
    <>
      <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
      <EmptyState className="mt-6" icon={icon} title="Nothing to show yet" body={`${what} will appear here when its module is added.`} />
    </>
  )
}
