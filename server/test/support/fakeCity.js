// A very small Byte City: enough to test our side of the conversation, including lost answers.
import { createServer } from 'node:http';
import { config } from '../../src/config.js';

export async function startFakeCity() {
  const city = {
    requests: [], // { method, path, body, key }
    inbox: [],
    cases: new Map(), // K-1 -> { runId, messageIds, actionIds }
    actions: new Map(), // A-1 -> action
    freezes: new Map(),
    accounts: new Map(), // id -> { account, transfers }. Empty: every account exists
    transfers: new Map(),
    files: new Map(), // F-1 -> Buffer
    failNext: [], // { match, status, error, happens }: `happens` = the city did it, but we get an error
  };
  const posts = (type) => city.requests.filter((r) => r.method === 'POST' && r.body?.type === type);
  city.actionPosts = posts;

  function startAction(caseId, body, key) {
    const known = [...city.actions.values()].find((a) => a.key === key);
    if (known) return known;
    const action = { action_id: `A-${city.actions.size + 1}`, case_id: caseId, type: body.type, ready_at: '2027-01-01T23:10:00+06:00', result: null, key, body };
    city.actions.set(action.action_id, action);
    city.cases.get(caseId).actionIds.push(action.action_id);
    return action;
  }

  function answer(method, path, body, key) {
    const [, , , runId, section, id, rest] = path.split('/');
    if (path.startsWith('/v1/documents')) return [200, { total: 0, next: null, documents: [] }];
    if (!section) {
      const cases = [...city.cases]
        .filter(([, c]) => c.runId === runId)
        .map(([case_id, c]) => ({ case_id, action_ids: c.actionIds }));
      return [200, { status: 'RUNNING', at: '2027-01-01T23:00:00+06:00', cases }];
    }
    if (section === 'inbox') return [200, { events: city.inbox.filter((e) => e.run_id === runId) }];
    if (section === 'banks') return [200, { bank: id, connected: true }];
    if (section === 'messages') return [200, { message_id: id }];
    if (section === 'freezes') return city.freezes.has(id) ? [200, city.freezes.get(id)] : [404, { error: 'FREEZE_NOT_FOUND' }];
    if (section === 'actions') return city.actions.has(id) ? [200, city.actions.get(id)] : [404, { error: 'ACTION_NOT_FOUND' }];
    if (section === 'accounts' && city.accounts.has(id)) {
      const { account, transfers } = city.accounts.get(id);
      return [200, rest === 'transfers' ? { account_id: id, transfers } : account];
    }
    if (section === 'accounts') return city.accounts.size ? [404, { error: 'ACCOUNT_NOT_FOUND' }] : [200, { account_id: id }];
    if (section === 'transfers') return city.transfers.has(id) ? [200, city.transfers.get(id)] : [404, { error: 'TRANSFER_NOT_FOUND' }];
    if (section === 'cases' && !id) {
      const taken = [...city.cases].find(([, c]) => c.runId === runId && c.messageIds.some((m) => body.message_ids.includes(m)));
      if (taken) return [409, { error: 'MESSAGE_IN_CASE', case_id: taken[0] }];
      const caseId = `K-${city.cases.size + 1}`;
      city.cases.set(caseId, { runId, messageIds: body.message_ids, actionIds: [] });
      return [201, { case_id: caseId }];
    }
    if (rest === 'actions') return [202, startAction(id, body, key)];
    if (rest === 'messages') {
      city.cases.get(id).messageIds.push(body.message_id);
      return [200, { case_id: id }];
    }
    if (rest === 'close') return [200, { case_id: id, outcome: body.outcome }];
    return [404, { error: 'NOT_FOUND' }];
  }

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    const path = req.url.split('?')[0];
    const key = req.headers['idempotency-key'];
    city.requests.push({ method: req.method, path: req.url, body, key, at: Date.now() });

    const file = city.files.get(path.split('/files/')[1]);
    if (file) return res.writeHead(200, { 'content-type': 'application/pdf' }).end(file);

    const index = city.failNext.findIndex((f) => f.match(req.method, path, body));
    const failure = index >= 0 ? city.failNext.splice(index, 1)[0] : null;
    const [status, data] =
      failure && !failure.happens ? [failure.status, { error: failure.error }] : answer(req.method, path, body, key);
    res.writeHead(failure ? failure.status : status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(failure ? { error: failure.error, message: failure.error } : data));
  });
  await new Promise((resolve) => server.listen(new URL(config.CITY_URL).port, '127.0.0.1', resolve));
  city.stop = () => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  return city;
}

export const isAction = (type) => (method, path, body) => method === 'POST' && body?.type === type;
