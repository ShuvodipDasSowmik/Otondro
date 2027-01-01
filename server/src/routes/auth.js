import { Router } from 'express';
import { z } from 'zod';
import { isProduction } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { credentialLimit, sessionLimit } from '../middleware/rateLimit.js';
import * as auth from '../services/auth.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const cookieBase = { httpOnly: true, sameSite: 'lax', secure: isProduction };
const accessCookie = { ...cookieBase, path: '/' };
const refreshCookie = { ...cookieBase, path: '/api/auth' };

function startSession(res, user, remember) {
  res.cookie('accessToken', auth.signAccessToken(user), { ...accessCookie, maxAge: 15 * MINUTE });
  res.cookie('refreshToken', auth.signRefreshToken(user, remember), {
    ...refreshCookie,
    maxAge: (remember ? 30 : 1) * DAY,
  });
}

const email = z.string().trim().toLowerCase().pipe(z.email().max(200));

const loginSchema = z.object({
  email,
  password: z.string().min(1).max(200),
  remember: z.boolean().default(false),
  portal: z.enum(['admin', 'bank']),
});

const signupSchema = z.object({
  bankId: z.string().min(1).max(10),
  fullName: z.string().trim().min(1).max(120),
  jobTitle: z.string().trim().max(120).nullish(),
  email,
  password: z.string().min(10).max(200),
});

const router = Router();

router.post('/login', credentialLimit, async (req, res) => {
  const body = loginSchema.parse(req.body);
  const user = await auth.login(body);
  startSession(res, user, body.remember);
  res.json({ user });
});

router.post('/signup', credentialLimit, async (req, res) => {
  const user = await auth.signup(signupSchema.parse(req.body));
  startSession(res, user, false);
  res.status(201).json({ user });
});

router.post('/refresh', sessionLimit, async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (!token) throw new HttpError(401, 'Sign in to continue', 'AUTH_REQUIRED');
  const { sub, remember } = auth.verifyRefreshToken(token);
  const user = await auth.findUserById(sub);
  if (!user) throw new HttpError(401, 'Session is no longer valid', 'TOKEN_INVALID');
  startSession(res, user, Boolean(remember));
  res.json({ user });
});

router.post('/logout', sessionLimit, (req, res) => {
  res.clearCookie('accessToken', accessCookie);
  res.clearCookie('refreshToken', refreshCookie);
  res.json({ ok: true });
});

router.get('/me', sessionLimit, requireAuth, (req, res) => res.json({ user: req.auth.user }));

export default router;
