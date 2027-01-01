import { rateLimit } from 'express-rate-limit';

const limiter = (windowMs, limit) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { message: 'Too many requests, try again later', code: 'RATE_LIMITED' } },
  });

export const healthLimit = limiter(60_000, 600);
export const credentialLimit = limiter(15 * 60_000, 30); // login + signup
export const sessionLimit = limiter(60_000, 120); // me, refresh, logout
export const apiLimit = limiter(60_000, 300);
export const eventsLimit = limiter(60_000, 6000); // the city sends bursts and retries
