// Diagrams behind the "i" buttons on the bank's case pages. Shape: see components/Diagram.jsx.
const node = (id, label, col, row, tone = 'plain', sub) => ({ id, label, col, row, tone, sub })
const edge = (from, to, label, extra) => ({ from, to, label, ...extra })

export const caseFlow = {
  title: 'How a case is handled',
  nodes: [
    node('message', 'Message', 0, 0),
    node('read', 'Read message', 1, 0, 'ai'),
    node('link', 'Link to case', 2, 0, 'code'),
    node('trace', 'Trace money', 3, 0, 'code'),
    node('judge', 'AI judge', 3, 1, 'ai'),
    node('decide', 'Decision', 2, 1, 'code'),
    node('gate', 'Safety gate', 1, 1, 'code'),
    node('act', 'Freeze, ask or close', 0, 1),
  ],
  edges: [
    edge('message', 'read'), edge('read', 'link'), edge('link', 'trace'), edge('trace', 'judge'),
    edge('judge', 'decide'), edge('decide', 'gate'), edge('gate', 'act'),
  ],
}

export const messageFlow = {
  title: 'How a client message is read',
  nodes: [
    node('message', 'Client message', 0, 1),
    node('find', 'Find IDs and amounts', 1, 1, 'code', 'patterns, 0 AI calls'),
    node('intent', 'Understand intent', 2, 1, 'ai', '1 light call'),
    node('case', 'Case', 3, 1, 'plain', 'theft or release'),
    node('answer', 'Answer from docs', 2, 0, 'ai', '1 light call'),
    node('fixed', 'Fixed reply', 2, 2, 'code'),
    node('pdf', 'Attached PDF', 0, 3),
    node('ocr', 'OCR', 1, 3, 'plain', 'PDF in, text out'),
  ],
  edges: [
    edge('message', 'find'), edge('find', 'intent'), edge('intent', 'case'),
    edge('intent', 'answer', 'question'), edge('intent', 'fixed', 'spam or thanks'),
    edge('pdf', 'ocr'), edge('ocr', 'case'),
  ],
}

export const moneyTrace = {
  title: 'How the money is followed',
  nodes: [
    node('theft', 'Stolen payment', 0, 0),
    node('lookup', 'Look up accounts', 1, 0, 'code'),
    node('engine', 'Evidence engine', 2, 0, 'stat', 'Python, no LLM'),
    node('holder', 'Who holds it now', 3, 0),
    node('map', 'Money map', 3, 1),
  ],
  edges: [
    edge('theft', 'lookup'), edge('lookup', 'engine'), edge('engine', 'holder'), edge('holder', 'map'),
    edge('engine', 'lookup', 'missing', { route: 'below', dashed: true }),
  ],
}

export const decisionFlow = {
  title: 'How a decision is made',
  nodes: [
    node('facts', 'Case facts', 0, 0),
    node('judge', 'AI judge', 1, 0, 'ai', 'light, medium if unsure'),
    node('engine', 'Decision engine', 2, 0, 'code'),
    node('rules', 'Bank rule sheet', 3, 0, 'store'),
    node('gate', 'Safety gate', 2, 1, 'code'),
    node('blocked', 'Blocked and recorded', 1, 1, 'stop'),
    node('act', 'Act at the bank', 2, 2, 'code'),
  ],
  edges: [
    edge('facts', 'judge'), edge('judge', 'engine'), edge('engine', 'gate'),
    edge('rules', 'engine'), edge('rules', 'gate', undefined, { route: 'vh' }),
    edge('gate', 'blocked', 'no'), edge('gate', 'act', 'yes'),
  ],
}

export const linkedCases = {
  title: 'How cases are linked',
  nodes: [
    node('a', 'Theft A', 0, 0),
    node('b', 'Theft B', 0, 1),
    node('account', 'Same account', 1, 0, 'code', 'one query, shops excluded'),
    node('linked', 'Linked, not merged', 2, 0, 'store'),
    node('judge', 'AI judge told', 3, 0, 'ai'),
  ],
  edges: [
    edge('a', 'account'), edge('b', 'account'), edge('account', 'linked'), edge('linked', 'judge'),
  ],
}

export const privacy = {
  title: 'What each bank can see',
  nodes: [
    node('full', 'Full case', 0, 0, 'store'),
    node('check', 'Server checks bank', 1, 0, 'code'),
    node('own', 'Own customers', 2, 0, 'plain', 'shown in full'),
    node('other', 'Other banks', 2, 1, 'plain', 'names, accounts hidden'),
  ],
  edges: [edge('full', 'check'), edge('check', 'own'), edge('check', 'other', undefined, { route: 'vh' })],
}
