import { config } from '../config.js';
import { HttpError } from '../middleware/errors.js';

const TIMEOUT_MS = 8000;

// POST/GET against the city with one retry on a network error or 5xx.
export async function cityRequest(path, { method = 'GET', body } = {}, retries = 1) {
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
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    // The city's error body is { error: "CODE", message }.
    error = new HttpError(res.status, data?.message ?? `City returned ${res.status}`, data?.error);
  } catch (err) {
    error = new HttpError(503, `City unreachable: ${err.name}`, 'CITY_UNREACHABLE');
  }
  if (error.status >= 500 && retries > 0) return cityRequest(path, { method, body }, retries - 1);
  throw error;
}

export const connectBank = (runId, bankId, token) =>
  cityRequest(`/v1/runs/${encodeURIComponent(runId)}/banks/${encodeURIComponent(bankId)}/connect`, {
    method: 'POST',
    body: { token },
  });
