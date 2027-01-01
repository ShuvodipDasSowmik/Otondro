// How the screens read a case step. The shapes are in docs/api-contract.md.
import { humanize } from '../documents/format.js'

/** REQUEST_FREEZE -> Request freeze; ordinary sentences are left alone. */
export const readable = (text) => (text && /^[A-Z_]+$/.test(text) ? humanize(text) : text)

export const isBlocked = (step) => Boolean(step.data?.blocked) || step.title.startsWith('AI proposed')
export const isDecision = (step) => Boolean(step.data?.factorsFor || step.data?.factorsAgainst) && !step.data.blocked

/** Text that tried to give the system orders, in whichever shape the step carries it. */
export function injectionSnippets({ data }) {
  const found = data?.injection ?? data?.givesOrders
  if (!found || found.flagged === false) return null
  if (typeof found === 'string') return [found]
  if (Array.isArray(found)) return found.length ? found : null
  return found.snippets ?? data.snippets ?? []
}

/** What is left when an officer only wants the turning points. */
export const isKey = (step) => isDecision(step) || step.unsure || isBlocked(step) || Boolean(step.data?.correction) || Boolean(injectionSnippets(step))

// Watched accounts report every transfer. Three or more in a row fold into one line.
const isWatchHit = (step) => step.actor === 'event' && step.title.startsWith('Money went') && !isKey(step)

export function groupSteps(steps) {
  const out = []
  for (let i = 0; i < steps.length;) {
    let end = i
    while (end < steps.length && isWatchHit(steps[end])) end++
    if (end - i >= 3) {
      out.push({ id: `hits-${steps[i].id}`, hits: steps.slice(i, end) })
      i = end
    } else {
      out.push(steps[i])
      i++
    }
  }
  return out
}
