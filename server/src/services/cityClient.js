// Every call to the city goes through this file. The event engine uses it too (teammate):
// use cityRequest / cityGet / cityGetBuffer so all traffic shares one rate limiter.
import { config } from '../config.js';
import { HttpError } from '../middleware/errors.js';

const TIMEOUT_MS = 8000;
const GAP_MS = 125; // at most 8 requests/second (the city allows 10 per run and 10 for documents)
const SLOW_DOWN_WAIT_MS = 1000;
const SLOW_DOWN_RETRIES = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Each caller reserves the next free slot, which queues requests in call order.
let nextSlot = 0;
async function takeSlot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + GAP_MS;
  if (at > now) await sleep(at - now);
}

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

// One request with the limiter, a retry on SLOW_DOWN, and one retry on a network error or 5xx.
async function send(path, { method = 'GET', body } = {}, { binary = false, retries = 1 } = {}) {
  let slowDowns = 0;
  for (;;) {
    await takeSlot();
    let error;
    try {
      const res = await fetch(`${config.CITY_URL}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${config.CITY_KEY}`,
          ...(body && { 'content-type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const type = res.headers.get('content-type') ?? '';
      const isFile = binary && res.ok && !type.includes('json');
      const buffer = isFile ? Buffer.from(await res.arrayBuffer()) : null;
      const data = isFile ? null : parseJson(await res.text());

      if (data?.error === 'SLOW_DOWN') {
        if (slowDowns++ < SLOW_DOWN_RETRIES) {
          await sleep(SLOW_DOWN_WAIT_MS);
          continue;
        }
        throw new HttpError(429, 'The city asked us to slow down', 'SLOW_DOWN');
      }
      if (res.ok && !binary) return data;
      if (isFile && buffer.length) return buffer;
      // The city's error body is { error: "CODE", message }.
      error = res.ok
        ? new HttpError(502, 'City did not return a file', 'CITY_BAD_FILE')
        : new HttpError(res.status, data?.message ?? `City returned ${res.status}`, data?.error);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      error = new HttpError(503, `City unreachable: ${err.name}`, 'CITY_UNREACHABLE');
    }
    if (error.status >= 500 && retries-- > 0) continue;
    throw error;
  }
}

export const cityRequest = (path, options, retries = 1) => send(path, options, { retries });

export const cityGet = (path) => send(path);

// For PDFs. Only paths on the city itself, so the key is never sent anywhere else.
export function cityGetBuffer(path) {
  if (!path?.startsWith('/')) {
    return Promise.reject(new HttpError(502, 'Unexpected file address from the city', 'CITY_BAD_FILE'));
  }
  return send(path, {}, { binary: true });
}

export const connectBank = (runId, bankId, token) =>
  cityRequest(`/v1/runs/${encodeURIComponent(runId)}/banks/${encodeURIComponent(bankId)}/connect`, {
    method: 'POST',
    body: { token },
  });
