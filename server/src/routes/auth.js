import { Router } from 'express';
import argon2 from 'argon2';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { loginLimiter, registerLimiter } from '../middleware/rateLimits.js';
import { requireAuth, requireLogin } from '../middleware/security.js';
import { sendVerificationCode, verifyCode, resendWait } from '../email/verification.js';
import { startSession } from '../session.js';
import { HttpError } from '../lib/errors.js';
import { todayUK, toDbDate } from '../lib/dates.js';
import { registerSchema, loginSchema, settingsSchema, verifyEmailSchema } from '../schemas.js';

export const authRouter = Router();

// Same work whether or not the email exists, so timing doesn't reveal accounts.
const DUMMY_HASH = await argon2.hash('not-a-real-password-just-for-timing');

const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  birthMonth: u.birthMonth,
  birthYear: u.birthYear,
  weekStartDay: u.weekStartDay,
  emailVerified: !!u.emailVerifiedAt,
});

// An unchecked account older than this no longer holds its email: someone who owns the inbox can sign up again.
const UNVERIFIED_HOLD_MS = 24 * 60 * 60 * 1000;

authRouter.post('/register', registerLimiter, async (req, res) => {
  const data = parse(registerSchema, req.body);
  const exists = await prisma.user.findUnique({ where: { email: data.email } });
  if (exists) {
    const abandoned = !exists.emailVerifiedAt && Date.now() - exists.createdAt.getTime() > UNVERIFIED_HOLD_MS;
    if (!abandoned) throw new HttpError(409, 'An account with that email already exists');
    await prisma.user.delete({ where: { id: exists.id } }); // never verified: it holds no data
  }

  const user = await prisma.user.create({
    data: {
      email: data.email,
      passwordHash: await argon2.hash(data.password),
      birthMonth: data.birthMonth,
      birthYear: data.birthYear,
    },
  });
  await startSession(req, user.id, false);
  // The account exists either way; if the email fails, "Send a new code" tries again.
  let emailSent = true;
  try {
    await sendVerificationCode(user);
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    emailSent = false;
  }
  res.status(201).json({ user: publicUser(user), emailSent });
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, password);
  if (!user || !ok) throw new HttpError(401, 'Email or password is wrong');

  await startSession(req, user.id, !!user.emailVerifiedAt);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('sid');
    res.status(204).end();
  });
});

authRouter.get('/me', requireLogin, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.session.userId } });
  if (!user) throw new HttpError(401, 'Please log in');
  // Current = no end date, or ending today or later.
  const activeJobs = await prisma.job.count({
    where: { userId: user.id, OR: [{ endDate: null }, { endDate: { gte: toDbDate(todayUK()) } }] },
  });
  // Not checked yet: how long until "Send a new code" works, so the page can count down.
  const resendInSecs = user.emailVerifiedAt ? 0 : await resendWait(user.id);
  res.json({ user: { ...publicUser(user), activeJobs, ...(!user.emailVerifiedAt && { resendInSecs }) } });
});

// Settings: week start day for weekly totals and the shifts view.
authRouter.patch('/me', requireAuth, async (req, res) => {
  const data = parse(settingsSchema, req.body);
  const user = await prisma.user.update({ where: { id: req.session.userId }, data });
  res.json({ user: publicUser(user) });
});

// Type in the emailed code.
authRouter.post('/verify-email', requireLogin, async (req, res) => {
  const { code } = parse(verifyEmailSchema, req.body);
  const userId = req.session.userId;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(401, 'Please log in');
  if (!user.emailVerifiedAt) await verifyCode(userId, code);
  req.session.emailVerified = true;
  res.json({ user: publicUser(await prisma.user.findUnique({ where: { id: userId } })) });
});

// "Send a new code": one a minute, five an hour.
authRouter.post('/resend-code', requireLogin, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.session.userId } });
  if (!user) throw new HttpError(401, 'Please log in');
  if (user.emailVerifiedAt) throw new HttpError(400, 'Your email is already checked');
  await sendVerificationCode(user);
  res.status(204).end();
});
