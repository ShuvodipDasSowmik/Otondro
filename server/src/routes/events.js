import { createHash, timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError } from '../middleware/errors.js';
import { eventsLimit } from '../middleware/rateLimit.js';
import { storeEvent } from '../services/events.js';
import { wake } from '../services/eventWorker.js';

const digest = (s) => createHash('sha256').update(s).digest();
const expected = digest(`Bearer ${config.CITY_KEY}`);

// Checked before the body is parsed. With no CITY_KEY configured, everything is rejected.
function requireCityKey(req, res, next) {
  const ok = config.CITY_KEY && timingSafeEqual(digest(req.get('authorization') ?? ''), expected);
  if (!ok) throw new HttpError(401, 'Invalid city key', 'AUTH_REQUIRED');
  next();
}

const eventSchema = z.looseObject({
  run_id: z.string().min(1).max(100),
  n: z.number().int().min(0).max(2_147_483_647),
  kind: z.string().min(1).max(50),
  at: z.string().max(100).optional(),
});

const router = Router();

router.post('/', eventsLimit, requireCityKey, express.json({ limit: '1mb' }), async (req, res) => {
  const event = eventSchema.parse(req.body);
  // A connection check belongs to no run (it says R-0), so there is nothing to keep.
  const stored = event.kind === 'CONNECTION_CHECK' ? null : await storeEvent(event);
  res.json({ ok: true });
  if (stored) wake();
});

export default router;
