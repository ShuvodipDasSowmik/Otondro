import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { apiLimit } from '../middleware/rateLimit.js';
import * as admin from '../services/admin.js';

const router = Router();
router.use(apiLimit, requireAuth, requireRole('admin'));

const userId = (req) => {
  const parsed = z.uuid().safeParse(req.params.userId);
  if (!parsed.success) throw new HttpError(404, 'Officer not found', 'NOT_FOUND');
  return parsed.data;
};

router.get('/banks', async (req, res) => {
  const [banks, latestRunId] = await Promise.all([admin.listAdminBanks(), admin.latestRunId()]);
  res.json({ banks, latestRunId });
});

router.post('/banks/:bankId/approve', async (req, res) =>
  res.json({ bank: await admin.approveBank(req.params.bankId, req.auth.userId) }),
);

router.post('/banks/:bankId/suspend', async (req, res) =>
  res.json({ bank: await admin.suspendBank(req.params.bankId) }),
);

router.post('/officers/:userId/approve', async (req, res) =>
  res.json({ officer: await admin.setOfficerStatus(userId(req), 'approved', req.auth.userId) }),
);

router.post('/officers/:userId/reject', async (req, res) =>
  res.json({ officer: await admin.setOfficerStatus(userId(req), 'rejected', req.auth.userId) }),
);

export default router;
