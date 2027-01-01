import { useEffect, useState } from 'react'

// 'auto' follows the operating system. index.html applies the same rule before first paint.
const media = () => window.matchMedia('(prefers-color-scheme: dark)')
const stored = () => {
  try { return localStorage.getItem('theme') || 'auto' } catch { return 'auto' }
}

export function useTheme() {
  const [theme, setTheme] = useState(stored)
  useEffect(() => {
    const query = media()
    const apply = () => {
      const night = theme === 'night' || (theme === 'auto' && query.matches)
      document.documentElement.dataset.theme = night ? 'night' : 'day'
    }
    apply()
    try { localStorage.setItem('theme', theme) } catch { /* private mode: lasts for this visit */ }
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [theme])
  return [theme, setTheme]
}
