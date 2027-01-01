import { findUserById, verifyAccessToken } from '../services/auth.js';
import { HttpError } from './errors.js';

// Loads the user and bank on every request, so a suspension takes effect at once.
export async function requireAuth(req, res, next) {
  const header = req.get('authorization');
  const token = req.cookies?.accessToken || (header?.startsWith('Bearer ') ? header.slice(7) : null);
  if (!token) throw new HttpError(401, 'Sign in to continue', 'AUTH_REQUIRED');

  const { sub } = verifyAccessToken(token);
  const user = await findUserById(sub);
  if (!user) throw new HttpError(401, 'Session is no longer valid', 'TOKEN_INVALID');

  req.auth = {
    userId: user.id,
    role: user.role,
    bankId: user.bank?.id ?? null,
    access: user.access,
    user,
  };
  next();
}

export const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.auth.role)) {
      throw new HttpError(403, 'You do not have permission to do this', 'FORBIDDEN_ROLE');
    }
    next();
  };

const blocked = {
  pending: ['Your access is waiting for approval', 'ACCESS_PENDING'],
  rejected: ['Your access request was rejected', 'ACCESS_REJECTED'],
  suspended: ["Your bank's portal is suspended", 'BANK_SUSPENDED'],
};

export function requireBankAccess(req, res, next) {
  if (req.auth.access !== 'full') throw new HttpError(403, ...blocked[req.auth.access]);
  next();
}
