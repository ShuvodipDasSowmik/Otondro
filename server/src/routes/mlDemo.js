// Admin-only illustration: trains the real shadow model on synthetic reviews. Nothing is read from or written to the database.
import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { apiLimit } from '../middleware/rateLimit.js';
import { runDemo } from '../services/mlDemo.js';

const router = Router();
router.use(apiLimit, requireAuth, requireRole('admin'));

router.post('/run', async (req, res) => res.json(await runDemo()));

export default router;
