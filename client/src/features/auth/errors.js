/** Copy for auth errors that is the same on every form. */
export function authErrorText(e) {
  if (e.code === 'ACCOUNT_LOCKED') return 'This account is locked for 10 minutes after 5 wrong tries. Try again later.'
  if (e.code === 'RATE_LIMITED') return 'Too many attempts. Wait a minute, then try again.'
  if (e.unreachable) return "The server didn't answer. Try again."
  return e.message
}
