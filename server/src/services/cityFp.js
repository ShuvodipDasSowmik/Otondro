import { createHash } from 'node:crypto';

// Same run_id from another city or registration is a different run.
export const cityFingerprint = (url, key) =>
  createHash('sha256').update(`${url}|${key}`).digest('hex').slice(0, 16);
