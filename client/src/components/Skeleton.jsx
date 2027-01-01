export default function Skeleton({ className = '' }) {
  return (
    <div className={`rounded-card border border-rule bg-surface p-5 space-y-4 animate-pulse ${className}`} aria-busy="true" aria-label="Loading">
      {['w-1/3 h-4', 'w-full h-3', 'w-11/12 h-3', 'w-4/5 h-3', 'w-full h-3', 'w-2/3 h-3'].map((size, i) => (
        <div key={i} className={`rounded-control bg-sunk ${size}`} />
      ))}
    </div>
  )
}
