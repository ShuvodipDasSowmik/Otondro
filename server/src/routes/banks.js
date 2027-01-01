import { Router } from 'express';
import { apiLimit } from '../middleware/rateLimit.js';
import { listBanks } from '../services/banks.js';

const router = Router();

router.get('/', apiLimit, async (req, res) => res.json({ banks: await listBanks() }));

export default router;
