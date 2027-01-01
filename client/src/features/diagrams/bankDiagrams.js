// Presentation diagrams for the bank portal pages. Shape: see components/Diagram.jsx.
const node = (id, col, row, label, tone, sub) => ({ id, col, row, label, tone, sub })
const edge = (from, to, label, dashed) => ({ from, to, label, dashed })

export const bankRules = {
  title: 'How bank rules are prepared',
  nodes: [
    node('docs', 0, 0, 'Bank documents', 'plain', '97, before the run'),
    node('keep', 1, 0, 'Keep those in force', 'code', 'bank, status, date'),
    node('cards', 2, 0, 'Rule cards', 'ai', '1 medium call per document'),
    node('sheet', 3, 0, 'Rule sheet', 'ai', '1 medium call per bank'),
    node('old', 1, 1, 'Old or off-topic', 'stop'),
    node('check', 3, 1, 'Code check', 'code', 'drops invalid rules'),
    node('used', 2, 1, 'Used in every case', 'store', '0 AI calls per case'),
  ],
  edges: [edge('docs', 'keep'), edge('keep', 'cards'), edge('cards', 'sheet'), edge('keep', 'old'), edge('sheet', 'check'), edge('check', 'used')],
}

export const ruleChange = {
  title: 'When a rule changes mid-run',
  nodes: [
    node('event', 0, 0, 'Rule change event', 'plain'),
    node('withdraw', 1, 0, 'Withdraw old rule', 'code'),
    node('cards', 2, 0, 'New cards and sheet', 'ai', 'about 2 calls'),
    node('recheck', 3, 0, 'Recheck freezes', 'code'),
    node('run', 2, 1, 'This run only', 'store'),
  ],
  edges: [edge('event', 'withdraw'), edge('withdraw', 'cards'), edge('cards', 'recheck'), edge('cards', 'run')],
}

export const freezeFlow = {
  title: 'How a freeze is made once',
  nodes: [
    node('plan', 0, 0, 'Approved plan', 'code', 'passed the safety gate'),
    node('save', 1, 0, 'Save with unique key', 'store'),
    node('ask', 1, 1, 'Ask the bank', 'plain'),
    node('retry', 0, 1, 'Fix reason, retry', 'code'),
    node('active', 2, 1, 'Freeze active', 'store'),
    node('check', 1, 2, "Check bank's list", 'code'),
    node('again', 2, 2, 'Send again', 'code', 'only if missing'),
  ],
  edges: [edge('plan', 'save'), edge('save', 'ask'), edge('ask', 'retry', 'refused'), edge('ask', 'active', 'accepted'), edge('ask', 'check', 'no answer'), edge('check', 'again')],
}

export const noticeFlow = {
  title: 'How notices are used',
  nodes: [
    node('question', 0, 0, 'Client question', 'plain'),
    node('notice', 0, 1, 'Bank notice', 'store'),
    node('answer', 1, 0, 'Write answer', 'ai', '1 light call'),
    node('privacy', 2, 0, 'Privacy check', 'code'),
    node('reply', 3, 0, 'Reply to client', 'plain'),
    node('never', 0, 2, "Can't allow a freeze", 'stop'),
  ],
  edges: [edge('question', 'answer'), edge('notice', 'answer'), edge('answer', 'privacy'), edge('privacy', 'reply'), edge('notice', 'never', undefined, true)],
}

export const correctionFlow = {
  title: 'How officer corrections are used',
  nodes: [
    node('officer', 0, 0, 'Officer marks wrong', 'plain'),
    node('saved', 1, 0, 'Saved correction', 'store'),
    node('similar', 2, 0, 'Find similar cases', 'stat', 'field match + similarity'),
    node('judge', 3, 0, 'AI judge warned', 'ai'),
    node('decision', 3, 1, 'Decision', 'code'),
    node('gate', 2, 1, 'Safety gate', 'code', 'still applies'),
  ],
  edges: [edge('officer', 'saved'), edge('saved', 'similar'), edge('similar', 'judge'), edge('judge', 'decision'), edge('decision', 'gate')],
}
