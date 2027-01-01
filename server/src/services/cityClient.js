// The only file that talks to the city. One function per route in docs/city/openapi.json.
import { setTimeout as sleep } from 'node:timers/promises';
import { config } from '../config.js';
import { HttpError } from '../middleware/errors.js';

const TIMEOUT_MS = 8000;
const MAX_TRIES = 4;
const FIRST_WAIT_MS = 300;
// The city allows 10 requests a second for each run. A few may go together, and the rest are spread out,
// so a delay on the way can't push two bursts into the same second.
const TOGETHER = 3;
const GAP_MS = 150;

// group: 'rejected' (a clear no), 'busy' (not done, try again), 'unclear' (it may or may not have worked)
export class CityError extends HttpError {
  constructor(status, body, group) {
    super(status, body?.message ?? `City returned ${status}`, body?.error ?? 'CITY_ERROR');
    this.group = group;
    this.field = body?.field;
    this.cityCaseId = body?.case_id;
  }
}

const nextFree = new Map(); // lane -> when a new request no longer counts as part of a burst

async function waitForSlot(lane) {
  const now = Date.now();
  const free = Math.max(nextFree.get(lane) ?? 0, now) + GAP_MS;
  nextFree.set(lane, free);
  const wait = free - TOGETHER * GAP_MS - now;
  if (wait > 0) await sleep(wait);
}

// BANK_UNAVAILABLE says "the request did not happen". BANK_TIMEOUT says "it may or may not have worked".
const groupOf = (status, code) => {
  if (status === 429 || code === 'SLOW_DOWN' || code === 'BANK_UNAVAILABLE') return 'busy';
  return status >= 500 ? 'unclear' : 'rejected';
};

async function readFile(res) {
  const isJson = res.headers.get('content-type')?.includes('json');
  const file = Buffer.from(await res.arrayBuffer());
  if (isJson || !file.length) {
    throw new CityError(502, { error: 'CITY_BAD_FILE', message: 'City did not return a file' }, 'rejected');
  }
  return file;
}

async function send(path, { method, body, headers, binary }) {
  let res;
  try {
    res = await fetch(`${config.CITY_URL}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${config.CITY_KEY}`,
        ...(body && { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return binary ? await readFile(res) : await res.json();
  } catch (err) {
    if (err instanceof CityError) throw err;
    throw new CityError(503, { error: 'CITY_UNREACHABLE', message: `No answer from the city: ${err.name}` }, 'unclear');
  }
  const error = await res.json().catch(() => null);
  throw new CityError(res.status, error, groupOf(res.status, error?.error));
}

// `repeatable`: doing it twice does no harm, so an unclear answer is simply sent again.
async function request(lane, path, { method = 'GET', repeatable = method === 'GET', ...options } = {}) {
  for (let tries = 1; ; tries++) {
    await waitForSlot(lane);
    try {
      return await send(path, { method, ...options });
    } catch (err) {
      const again = err.group === 'busy' || (err.group === 'unclear' && repeatable);
      if (!again || tries === MAX_TRIES) throw err;
      await sleep(FIRST_WAIT_MS * 2 ** (tries - 1));
    }
  }
}

const LIBRARY = 'library'; // requests outside a run have their own limit
const PAGE_SIZE = 50;

const url = (strings, ...ids) => String.raw({ raw: strings }, ...ids.map(encodeURIComponent));
const withQuery = (path, params) => {
  const given = Object.entries(params).filter(([, value]) => value != null);
  return given.length ? `${path}?${new URLSearchParams(given)}` : path;
};

async function allDocuments(lane, path, { issuer } = {}) {
  const documents = [];
  for (;;) {
    const page = await request(lane, withQuery(path, { issuer, limit: PAGE_SIZE, offset: documents.length }));
    documents.push(...page.documents);
    if (!page.next || page.documents.length === 0) return documents;
  }
}

// ---------- Any path the city gave us, such as an attachment's url ----------
const laneOf = (path) => decodeURIComponent(path.match(/^\/v1\/runs\/([^/?]+)/)?.[1] ?? LIBRARY);

export const cityGet = (path) => request(laneOf(path), path);

// Only paths on the city itself, so the key is never sent anywhere else.
export async function cityGetBuffer(path) {
  if (!path?.startsWith('/')) {
    throw new CityError(502, { error: 'CITY_BAD_FILE', message: 'Unexpected file address from the city' }, 'rejected');
  }
  return request(laneOf(path), path, { binary: true });
}

// ---------- Bank documents ----------
export const listDocuments = (filter) => allDocuments(LIBRARY, '/v1/documents', filter);
export const listRunDocuments = (runId, filter) => allDocuments(runId, url`/v1/runs/${runId}/documents`, filter);
export const getDocumentFile = (docId) => request(LIBRARY, url`/v1/documents/${docId}/file`, { binary: true });

// ---------- The run ----------
export const getRun = (runId) => request(runId, url`/v1/runs/${runId}`);
export const getInbox = async (runId, after) =>
  (await request(runId, withQuery(url`/v1/runs/${runId}/inbox`, { after }))).events;
export const connectBank = (runId, bankId, token) =>
  request(runId, url`/v1/runs/${runId}/banks/${bankId}/connect`, { method: 'POST', body: { token }, repeatable: true });

// ---------- Look up ----------
export const getTransfer = (runId, ref) => request(runId, url`/v1/runs/${runId}/transfers/${ref}`);
export const getAccount = (runId, accountId) => request(runId, url`/v1/runs/${runId}/accounts/${accountId}`);
export const getAccountTransfers = async (runId, accountId, { from, to } = {}) =>
  (await request(runId, withQuery(url`/v1/runs/${runId}/accounts/${accountId}/transfers`, { from, to }))).transfers;
export const getAction = (runId, actionId) => request(runId, url`/v1/runs/${runId}/actions/${actionId}`);
export const getFreeze = (runId, freezeId) => request(runId, url`/v1/runs/${runId}/freezes/${freezeId}`);
export const getRunFile = (runId, fileId) => request(runId, url`/v1/runs/${runId}/files/${fileId}`, { binary: true });

// ---------- Cases. Use cityActions.js, which also records what was done ----------
// A repeated reply only reaches the customer twice. That is better than no reply.
export const postReply = (runId, messageId, message) =>
  request(runId, url`/v1/runs/${runId}/messages/${messageId}/reply`, {
    method: 'POST',
    body: { message },
    repeatable: true,
  });

// Returns the city's case id. A message that already has a case gives that case.
export async function postCase(runId, messageIds) {
  try {
    const body = { message_ids: messageIds };
    return (await request(runId, url`/v1/runs/${runId}/cases`, { method: 'POST', body, repeatable: true })).case_id;
  } catch (err) {
    if (err.code === 'MESSAGE_IN_CASE' && err.cityCaseId) return err.cityCaseId;
    throw err;
  }
}

export async function postCaseMessage(runId, cityCaseId, messageId) {
  const path = url`/v1/runs/${runId}/cases/${cityCaseId}/messages`;
  try {
    await request(runId, path, { method: 'POST', body: { message_id: messageId }, repeatable: true });
  } catch (err) {
    if (err.code !== 'MESSAGE_IN_CASE' || err.cityCaseId !== cityCaseId) throw err;
  }
}

export async function postClose(runId, cityCaseId, body) {
  try {
    await request(runId, url`/v1/runs/${runId}/cases/${cityCaseId}/close`, { method: 'POST', body, repeatable: true });
  } catch (err) {
    if (err.code !== 'CASE_CLOSED') throw err;
  }
}

// Not repeatable: after an unclear answer the caller must check what happened first (R20).
export const postAction = (runId, cityCaseId, action, idempotencyKey) =>
  request(runId, url`/v1/runs/${runId}/cases/${cityCaseId}/actions`, {
    method: 'POST',
    body: action,
    headers: { 'idempotency-key': idempotencyKey },
  });
