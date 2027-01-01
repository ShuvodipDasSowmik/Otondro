const bar = (className) => <div className={`rounded-control bg-sunk ${className}`} />

/** Same shape as the case list, so nothing jumps when it arrives. */
export function CaseListSkeleton() {
  return (
    <div className="mt-5 animate-pulse" aria-busy="true" aria-label="Loading cases">
      {bar('h-9 w-full max-w-md')}
      <div className="mt-4 divide-y divide-rule rounded-card border border-rule bg-surface">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="grid gap-3 px-4 py-4 md:grid-cols-[7rem_minmax(0,1fr)_8rem_10rem] md:items-center">
            {bar('h-4 w-16')}
            <div className="space-y-2">{bar('h-4 w-2/3')}{bar('h-3 w-5/6')}{bar('h-5 w-1/3')}</div>
            {bar('h-4 w-20 md:justify-self-end')}
            {bar('h-6 w-24 md:justify-self-end')}
          </div>
        ))}
      </div>
    </div>
  )
}

export function CaseDetailSkeleton() {
  return (
    <div className="mt-4 animate-pulse space-y-4" aria-busy="true" aria-label="Loading case">
      {bar('h-4 w-48')}
      {bar('h-9 w-full max-w-xl')}
      <div className="h-56 rounded-card border border-rule bg-surface" />
      {bar('h-10 w-full max-w-lg')}
      <div className="h-40 rounded-card border border-rule bg-surface" />
    </div>
  )
}
