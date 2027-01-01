// The only file that talks to the ML service (mlserver, docs/api-contract.md).
import { config } from '../config.js';
import { HttpError } from '../middleware/errors.js';

const TIMEOUT_MS = 10_000;
const TRIES = 2; // it only calculates, so asking again does no harm

// `schema` (Zod) names what the caller relies on. Throws 503 ML_UNAVAILABLE.
export async function askMl(path, schema, body) {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(`${config.ML_SERVER_URL}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return schema.parse(await res.json());
    } catch (err) {
      if (tries === TRIES) throw new HttpError(503, `ML service: ${err.message}`, 'ML_UNAVAILABLE');
    }
  }
}
