import { Router } from 'express';
import { requireAuth, requireBankAccess, requireRole } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { apiLimit } from '../middleware/rateLimit.js';
import * as rules from '../services/bankRules.js';

const router = Router();
router.use(apiLimit, requireAuth, requireRole('bank_officer'), requireBankAccess);

router.get('/', async (req, res) => res.json({ documents: await rules.listBankDocuments(req.auth.bankId) }));

router.get('/:id', async (req, res) => {
  const found = await rules.getBankDocument(req.auth.bankId, req.params.id);
  if (!found) throw new HttpError(404, 'Document not found', 'NOT_FOUND');
  res.json(found);
});

export default router;
