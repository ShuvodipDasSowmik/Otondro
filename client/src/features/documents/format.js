const languages = { en: 'English', bn: 'Bangla', mixed: 'English + Bangla' }
export const languageName = (code) => languages[code] ?? code

// Issuer codes as the city sends them -> names officers recognise.
const issuers = { BCB: 'Byte City Bank', DOEL: 'Doel Wallet', NEON: 'Neon Bank', OHB: 'Old Harbour Bank', SKY: 'Skyline Bank', CITY: 'City Banking Office' }
export const issuerName = (code) => issuers[code] ?? code

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export function formatDate(value) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export const formatTaka = (n) => `৳${n.toLocaleString('en-IN')}`

/** REQUEST_FREEZE -> Request freeze */
export function humanize(value) {
  const words = String(value).replace(/_/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Rule conditions are free-form JSON; flatten a value into readable text. */
export function conditionText(value) {
  if (value === null || value === undefined || value === '') return ''
  if (Array.isArray(value)) return value.map(conditionText).filter(Boolean).join('; ')
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([k, v]) => [k, conditionText(v)])
      .filter(([, v]) => v)
      .map(([k, v]) => `${humanize(k)}: ${v}`)
      .join('; ')
  }
  return String(value)
}
