import { rateLimit, ipKeyGenerator } from 'express-rate-limit';

const tooMany = (_req, res) => res.status(429).json({ error: 'Too many attempts. Try again later.' });

// 5 failed logins per email per IP in 15 minutes; the 6th gets 429. Successful logins don't count.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${String(req.body?.email || '').toLowerCase()}`,
  handler: tooMany,
});

// New accounts per IP per hour. Tests raise this with REGISTER_LIMIT.
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.REGISTER_LIMIT) || 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooMany,
});

// Payslip uploads per account per hour (each one may call the AI). Tests raise it with UPLOAD_LIMIT.
export const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.UPLOAD_LIMIT) || 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.session?.userId || ipKeyGenerator(req.ip),
  handler: (_req, res) => res.status(429).json({ error: 'Too many uploads. Try again in an hour.' }),
});

// Starting HMRC sign-in, per account per hour.
export const hmrcConnectLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.HMRC_CONNECT_LIMIT) || 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.session?.userId || ipKeyGenerator(req.ip),
  handler: (_req, res) => res.status(429).json({ error: 'Too many tries. Try again in an hour.' }),
});

// "Download everything" decrypts every payslip, so it's limited per account per hour.
export const exportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.EXPORT_LIMIT) || 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.session?.userId || ipKeyGenerator(req.ip),
  handler: (_req, res) => res.status(429).json({ error: 'Too many downloads. Try again in an hour.' }),
});

// Wrong passwords on "Delete account", per account: 5 in 15 minutes. A correct one doesn't count.
export const deleteAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.session?.userId || ipKeyGenerator(req.ip),
  handler: tooMany,
});
