import { Router } from 'express';
import argon2 from 'argon2';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { loginLimiter, registerLimiter } from '../middleware/rateLimits.js';
import { requireAuth } from '../middleware/security.js';
import { startSession } from '../session.js';
import { HttpError } from '../lib/errors.js';
import { todayUK, toDbDate } from '../lib/dates.js';
import { registerSchema, loginSchema, settingsSchema } from '../schemas.js';

export const authRouter = Router();

// Same work whether or not the email exists, so timing doesn't reveal accounts.
const DUMMY_HASH = await argon2.hash('not-a-real-password-just-for-timing');

const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  birthMonth: u.birthMonth,
  birthYear: u.birthYear,
  weekStartDay: u.weekStartDay,
});

authRouter.post('/register', registerLimiter, async (req, res) => {
  const data = parse(registerSchema, req.body);
  const exists = await prisma.user.findUnique({ where: { email: data.email } });
  if (exists) throw new HttpError(409, 'An account with that email already exists');

  const user = await prisma.user.create({
    data: {
      email: data.email,
      passwordHash: await argon2.hash(data.password),
      birthMonth: data.birthMonth,
      birthYear: data.birthYear,
    },
  });
  await startSession(req, user.id);
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, password);
  if (!user || !ok) throw new HttpError(401, 'Email or password is wrong');

  await startSession(req, user.id);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('sid');
    res.status(204).end();
  });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.session.userId } });
  if (!user) throw new HttpError(401, 'Please log in');
  // Current = no end date, or ending today or later.
  const activeJobs = await prisma.job.count({
    where: { userId: user.id, OR: [{ endDate: null }, { endDate: { gte: toDbDate(todayUK()) } }] },
  });
  res.json({ user: { ...publicUser(user), activeJobs } });
});

// Settings: week start day for weekly totals and the shifts view.
authRouter.patch('/me', requireAuth, async (req, res) => {
  const data = parse(settingsSchema, req.body);
  const user = await prisma.user.update({ where: { id: req.session.userId }, data });
  res.json({ user: publicUser(user) });
});
