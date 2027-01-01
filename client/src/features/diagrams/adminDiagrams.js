// Diagrams behind the "i" buttons on the admin pages. Layout rules: components/Diagram.jsx

const n = (id, label, col, row, tone = 'plain', sub) => ({ id, label, col, row, tone, sub })
const e = (from, to, label, route) => ({ from, to, label, route })

export const serverMap = {
  title: 'How the server is built',
  nodes: [
    n('web', 'Browser · Byte City', 0, 1),
    n('api', 'Express server', 1, 1, 'code', 'one public port'),
    n('db', 'Postgres', 2, 0, 'store', 'Neon'),
    n('ml', 'ML service', 2, 1, 'stat', 'Python, internal only'),
    n('llm', 'Gemini', 2, 2, 'ai'),
  ],
  edges: [e('web', 'api'), e('api', 'db', undefined, 'vh'), e('api', 'ml'), e('api', 'llm', undefined, 'vh')],
}

export const eventQueue = {
  title: 'How events are handled',
  nodes: [
    n('event', 'Byte City event', 0, 0),
    n('key', 'Check key', 1, 0, 'code'),
    n('save', 'Save once', 2, 0, 'store', 'repeat is ignored'),
    n('ok', 'Reply OK', 3, 0, 'code'),
    n('worker', 'Worker', 2, 1, 'code', '6 lanes, 1 per case'),
    n('step', 'Case step', 3, 1, 'code'),
    n('done', 'Done', 3, 2, 'store'),
  ],
  edges: [e('event', 'key'), e('key', 'save'), e('save', 'ok'), e('save', 'worker'), e('worker', 'step'), e('step', 'done')],
}

export const failureFlow = {
  title: 'When something fails',
  nodes: [
    n('event', 'Saved event', 0, 0, 'store'),
    n('restart', 'Restart', 0, 1, 'plain', 'unfinished work requeued'),
    n('worker', 'Worker', 1, 0, 'code'),
    n('done', 'Done', 1, 1, 'store'),
    n('failed', 'Failed', 2, 0, 'plain', '3 tries; outage up to 60'),
    n('admin', 'Shown to admin', 3, 0, 'stop'),
  ],
  edges: [
    e('event', 'worker'), e('restart', 'event'), e('worker', 'done'), e('worker', 'failed', 'fails'),
    e('failed', 'worker', 'try again', 'above'), e('failed', 'admin', 'gave up'),
  ],
}

export const costFlow = {
  title: 'How AI cost is kept low',
  nodes: [
    n('task', 'Task', 0, 0),
    n('code', 'Can code do it?', 1, 0, 'code', 'IDs, rules, templates'),
    n('seen', 'Seen before?', 2, 0, 'store', 'reuse the answer'),
    n('light', 'Light model', 2, 1, 'ai'),
    n('medium', 'Medium model', 3, 1, 'ai', 'only when unsure'),
    n('cost', 'Cost saved', 2, 2, 'store', 'every call'),
  ],
  edges: [
    e('task', 'code'), e('code', 'seen', 'no'), e('seen', 'light', 'no'), e('light', 'medium', 'unsure'),
    e('light', 'cost'), e('medium', 'cost', undefined, 'vh'),
  ],
}

export const reviewFlow = {
  title: 'How reviews improve decisions',
  nodes: [
    n('decision', 'AI decision', 0, 0, 'ai'),
    n('review', 'Officer review', 1, 0, 'plain', 'right or wrong'),
    n('saved', 'Saved', 2, 0, 'store'),
    n('later', 'Similar case later', 2, 1, 'stat'),
    n('judged', 'Judged with care', 3, 1, 'ai'),
    n('gate', 'Safety gate', 3, 2, 'code'),
  ],
  edges: [e('decision', 'review'), e('review', 'saved'), e('saved', 'later'), e('later', 'judged'), e('judged', 'gate')],
}

export const bankAccess = {
  title: 'How a bank gets access',
  nodes: [
    n('signup', 'Bank signs up', 0, 0),
    n('waiting', 'Waiting', 1, 0, 'store'),
    n('admin', 'Admin decides', 2, 0),
    n('approved', 'Approved', 3, 0, 'code', 'sees its own cases'),
    n('suspended', 'Suspended', 2, 1, 'stop', 'blocked at once'),
  ],
  edges: [e('signup', 'waiting'), e('waiting', 'admin'), e('admin', 'approved'), e('admin', 'suspended')],
}
