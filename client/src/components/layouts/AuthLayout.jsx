import Icon from '../Icon.jsx'

export function Brand({ size = 'lg', inverted }) {
  return (
    <div className="flex items-center gap-3">
      <span className={`inline-flex items-center justify-center rounded-control ${size === 'lg' ? 'size-10' : 'size-9'} ${inverted ? 'bg-on-primary text-primary' : 'bg-primary text-on-primary'}`}>
        <Icon name="hourglass" className="size-5" />
      </span>
      <span className={`font-display font-semibold ${size === 'lg' ? 'text-xl' : 'text-lg'}`}>Golden Hour</span>
    </div>
  )
}

/** tone 'ink' for staff, 'primary' for banks. children is the form. */
export default function AuthLayout({ tone = 'primary', headline, lede, footer, children }) {
  const ink = tone === 'ink'
  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className={`hidden lg:flex flex-col justify-between gap-8 p-12 ${ink ? 'bg-ink text-on-ink' : 'bg-primary text-on-primary'}`}>
        <Brand inverted={!ink} />
        <div>
          <p className="font-display text-4xl font-semibold leading-[1.1] text-balance">{headline}</p>
          <p className={`mt-4 max-w-[46ch] ${ink ? 'text-on-ink-muted' : 'text-primary-tint'}`}>{lede}</p>
        </div>
        <div>{footer}</div>
      </div>
      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden mb-8"><Brand size="sm" /></div>
          {children}
        </div>
      </div>
    </main>
  )
}
