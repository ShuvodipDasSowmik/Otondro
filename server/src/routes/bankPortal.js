import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireBankAccess, requireRole } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { apiLimit } from '../middleware/rateLimit.js';
import * as portal from '../services/bankPortal.js';
import * as reviews from '../services/reviews.js';

const router = Router();
// Per route, not router.use: this router sits on /api/bank next to /api/bank/documents.
const officer = [apiLimit, requireAuth, requireRole('bank_officer'), requireBankAccess];

const caseQuery = z.object({
  status: z.enum(['open', 'closed']).optional(),
  flag: z.enum(['urgent', 'unsure', 'linked']).optional(),
  run: z.string().optional(),
});
const freezeQuery = z.object({
  status: z.enum(['REQUESTED', 'STARTING', 'ACTIVE', 'UNDER_REVIEW', 'LAPSED', 'RELEASED', 'REJECTED']).optional(),
});
export const noticeBody = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(600),
});

const found = (value, what) => {
  if (!value) throw new HttpError(404, `${what} not found`, 'NOT_FOUND');
  return value;
};
const idParam = (req, what) => found(z.uuid().safeParse(req.params.id).data, what);

router.get('/cases', officer, async (req, res) => {
  const { status, flag, run } = caseQuery.parse(req.query);
  const filter = portal.parseRunFilter(run);
  if (!filter) throw new HttpError(400, 'run: use "all" or a run id such as R-3', 'VALIDATION');
  res.json(await portal.listCases(req.auth.bankId, { status, flag, filter }));
});

router.get('/cases/:id', officer, async (req, res) => {
  const id = idParam(req, 'Case');
  const view = found(await portal.getCase(req.auth.bankId, id), 'Case');
  res.json(await reviews.withReviews(req.auth.bankId, id, view));
});

// ---------- Officer corrections (O3) ----------

router.put('/cases/:id/steps/:stepId/review', officer, async (req, res) => {
  const id = idParam(req, 'Case');
  const stepId = found(z.coerce.number().int().positive().safeParse(req.params.stepId).data, 'Decision');
  const body = reviews.reviewBody.parse(req.body ?? {});
  res.json(await reviews.saveReview({ bankId: req.auth.bankId, officerId: req.auth.userId, caseId: id, stepId, ...body }));
});

router.get('/corrections', officer, async (req, res) => {
  res.json({ corrections: await reviews.listCorrections(req.auth.bankId) });
});

router.get('/reviews/summary', officer, async (req, res) => {
  res.json(await reviews.bankSummary(req.auth.bankId));
});

router.get('/freezes', officer, async (req, res) => {
  res.json({ freezes: await portal.listFreezes(req.auth.bankId, freezeQuery.parse(req.query)) });
});

router.get('/notices', officer, async (req, res) => {
  res.json({ notices: await portal.listNotices(req.auth.bankId) });
});

router.post('/notices', officer, async (req, res) => {
  const body = noticeBody.parse(req.body ?? {});
  res.status(201).json({ notice: await portal.createNotice(req.auth.bankId, req.auth.userId, body) });
});

router.put('/notices/:id', officer, async (req, res) => {
  const id = idParam(req, 'Notice');
  const body = noticeBody.parse(req.body ?? {});
  res.json({ notice: found(await portal.replaceNotice(req.auth.bankId, id, body), 'Notice') });
});

router.delete('/notices/:id', officer, async (req, res) => {
  found(await portal.deleteNotice(req.auth.bankId, idParam(req, 'Notice')), 'Notice');
  res.json({ ok: true });
});

export default router;
