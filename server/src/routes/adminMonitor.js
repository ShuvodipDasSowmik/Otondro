// Admin monitoring (F17). Mounted inside routes/admin.js, which already requires an admin.
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errors.js';
import * as monitor from '../services/adminMonitor.js';
import { parseRunFilter } from '../services/bankPortal.js';
import { adminSummary } from '../services/reviews.js';

const router = Router();

export const activityQuery = z.object({
  run: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const runFilter = (run) => {
  const filter = parseRunFilter(run);
  if (!filter) throw new HttpError(400, 'run must be "all" or a run id such as R-3', 'VALIDATION');
  return filter;
};

router.get('/activity', async (req, res) => {
  const { run, limit } = activityQuery.parse(req.query);
  res.json(await monitor.activity(runFilter(run), limit));
});

router.get('/runs', async (req, res) => res.json(await monitor.runs()));

router.get('/costs', async (req, res) => res.json(await monitor.costs(runFilter(req.query.run))));

router.get('/settings', (req, res) => res.json(monitor.settings()));

router.get('/reviews/summary', async (req, res) => res.json(await adminSummary())); // O3

router.get('/shadow-model', async (req, res) => res.json(await monitor.shadowModel())); // O3

router.post('/settings/test-city', async (req, res) => res.json(await monitor.testCity()));

export default router;
