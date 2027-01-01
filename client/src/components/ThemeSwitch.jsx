import { useTheme } from '../hooks/useTheme.js'

const options = [['day', 'Day'], ['night', 'Night'], ['auto', 'Auto']]

export default function ThemeSwitch() {
  const [theme, setTheme] = useTheme()
  return (
    <fieldset className="mt-4 px-2.5">
      <legend className="mb-1 text-xs text-ink-faint">Desk light</legend>
      <div className="flex gap-1 rounded-control bg-sunk p-1">
        {options.map(([value, label]) => (
          <label key={value} className="flex-1 cursor-pointer rounded-control py-1 text-center text-ink-muted has-checked:bg-surface has-checked:font-medium has-checked:text-ink has-checked:shadow-card has-focus-visible:outline-2 has-focus-visible:outline-focus">
            <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => setTheme(value)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
