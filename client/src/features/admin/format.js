const sources = { test_runner: 'Test Runner', evaluator: 'Evaluator' }
export const sourceName = (source) => sources[source] ?? source

const stages = {
  judge: 'Decisions',
  read: 'Reading messages',
  link: 'Linking cases',
  rule: 'Rule lookup',
  rule_sheet: 'Rule sheets',
  reply: 'Replies and reports',
  answer: 'Answering questions',
  ocr: 'PDF reading',
  prepare_docs: 'Document preparation',
}
export const stageName = (stage) => stages[stage] ?? stage

export function formatUsd(value) {
  const digits = value >= 1 || value === 0 ? 2 : value >= 0.01 ? 3 : 4
  return `$${value.toFixed(digits)}`
}

export const formatCount = (n) => n.toLocaleString('en-US')

/** A real (not city) moment, in the viewer's own time. */
export const localTime = (value) =>
  value ? new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'
