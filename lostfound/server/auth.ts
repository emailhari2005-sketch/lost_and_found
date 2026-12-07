import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { db, type StoredUser } from './db.ts';
import type { PublicUser } from '../shared/types.ts';

// Process-scoped secret fallback if JWT_SECRET env var is not configured
const PROCESS_JWT_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  return process.env.JWT_SECRET?.trim() || PROCESS_JWT_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export interface AuthTokenPayload {
  userId: string;
  role: 'student' | 'admin';
}

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AuthTokenPayload;
    if (!decoded || typeof decoded.userId !== 'string') return null;
    return decoded;
  } catch {
    return null;
  }
}

export function sanitizeUser(user: StoredUser, includePrivate = false): PublicUser {
  const base: PublicUser = {
    id: user.id,
    name: user.name,
    department: user.department,
    academicYear: user.academicYear,
    role: user.role,
    createdAt: user.createdAt,
  };
  if (includePrivate) {
    base.regNumber = user.regNumber;
    base.email = user.email;
  }
  return base;
}

export const AUTH_COOKIE_NAME = 'cr_session';

export function setAuthCookie(req: Request, res: Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${Math.floor(maxAgeMs / 1000)}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.cookie(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: maxAgeMs,
      path: '/',
    });
  }
}

export function clearAuthCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `${AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.clearCookie(AUTH_COOKIE_NAME, { path: '/' });
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  let token: string | undefined;
  let usedCookie = false;

  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.cookies && typeof req.cookies[AUTH_COOKIE_NAME] === 'string') {
    token = req.cookies[AUTH_COOKIE_NAME];
    usedCookie = true;
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  // CSRF defense for cookie-authenticated state-changing requests
  if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
    let originOk = false;
    if (origin && host) {
      try {
        const parsed = new URL(origin);
        originOk = parsed.host === host;
      } catch {
        originOk = false;
      }
    }
    if (!originOk && !hasCustomHeader) {
      res.status(403).json({ error: 'Request origin verification failed.' });
      return;
    }
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const user = await db.findUserById(payload.userId);
  if (!user) {
    res.status(401).json({ error: 'Account no longer exists.' });
    return;
  }

  req.authUser = user;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export function isNonEmptyString(val: unknown, maxLen = 500): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.trim().length <= maxLen;
}
