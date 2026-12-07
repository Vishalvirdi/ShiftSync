import { HttpError } from '../lib/errors.js';
import { prisma } from '../db.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// The only route that takes a file upload instead of JSON (still same-origin only).
const MULTIPART_ROUTES = new Set(['POST /payslips']);

// Cross-site request protection for the API:
// every change request must come from our own origin and (if it has a body) be JSON.
export function originCheck(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  // req.protocol and req.host honour X-Forwarded-* from one trusted proxy (Vite in dev, Render in production).
  const allowed = new Set([`${req.protocol}://${req.host}`]);
  for (const o of (process.env.APP_ORIGINS || '').split(',')) if (o.trim()) allowed.add(o.trim());

  if (!origin || !allowed.has(origin)) {
    return next(new HttpError(403, 'Cross-site request blocked'));
  }

  const hasBody = Number(req.get('content-length') || 0) > 0 || req.get('transfer-encoding');
  const multipartOk = MULTIPART_ROUTES.has(`${req.method} ${req.path}`) && req.is('multipart/form-data');
  if (hasBody && !req.is('application/json') && !multipartOk) {
    return next(new HttpError(415, 'Send JSON'));
  }
  next();
}

// Signed in, verified or not: for the sign-in pages (me, verify email, resend code, log out, delete account).
export function requireLogin(req, _res, next) {
  if (!req.session?.userId) return next(new HttpError(401, 'Please log in'));
  next();
}

// Signed in with a checked email: everything else. 403 VERIFY_EMAIL until the code is typed in.
// Sessions from before email checks don't know yet, so they look it up once.
export async function requireAuth(req, _res, next) {
  if (!req.session?.userId) return next(new HttpError(401, 'Please log in'));
  if (req.session.emailVerified === undefined) {
    try {
      const user = await prisma.user.findUnique({ where: { id: req.session.userId }, select: { emailVerifiedAt: true } });
      if (!user) return next(new HttpError(401, 'Please log in'));
      req.session.emailVerified = !!user.emailVerifiedAt;
    } catch (err) {
      return next(err);
    }
  }
  if (!req.session.emailVerified) {
    return next(new HttpError(403, 'Check your email: type in the code we sent to finish your account.', [{ path: 'email', message: 'VERIFY_EMAIL' }]));
  }
  next();
}
