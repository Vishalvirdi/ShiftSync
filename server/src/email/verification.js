import { prisma } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { CODE_TTL_MS, MAX_ATTEMPTS, newCode, hashCode, codeMatches, canSend, verificationEmail } from './codes.js';
import { sendEmail, EmailError } from './mailer.js';

async function sendCheck(userId) {
  const sends = await prisma.emailCode.findMany({
    where: { userId, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return canSend(sends);
}

// Seconds until another code can be sent (0 = now).
export async function resendWait(userId) {
  return (await sendCheck(userId)).retryAfterSecs;
}

// Email a fresh code (it replaces any older one). Throws 429 if sending too often.
export async function sendVerificationCode(user) {
  const allowed = await sendCheck(user.id);
  if (!allowed.ok) {
    throw new HttpError(429, `Wait ${allowed.retryAfterSecs} seconds before asking for another code.`, [
      { path: 'retryAfterSecs', message: String(allowed.retryAfterSecs) },
    ]);
  }

  const code = newCode();
  const row = await prisma.emailCode.create({
    data: { userId: user.id, codeHash: hashCode(user.id, code), expiresAt: new Date(Date.now() + CODE_TTL_MS) },
  });
  try {
    await sendEmail({ to: user.email, ...verificationEmail(code) });
  } catch (err) {
    // Not sent: don't let it count against the resend limits.
    await prisma.emailCode.delete({ where: { id: row.id } });
    if (err instanceof EmailError) {
      console.error(`Verification email not sent: ${err.message}`);
      throw new HttpError(503, "We couldn't send the email just now. Try again in a minute.");
    }
    throw err;
  }
}

// Check a typed code against the newest one. On success the account is verified.
export async function verifyCode(userId, code) {
  const latest = await prisma.emailCode.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } });
  const fail = (message, status = 400) => new HttpError(status, 'Invalid request', [{ path: 'code', message }]);

  if (!latest || latest.usedAt) throw fail('Ask for a new code.');
  if (latest.attempts >= MAX_ATTEMPTS) throw fail('Too many wrong tries. Ask for a new code.', 429);
  if (latest.expiresAt.getTime() < Date.now()) throw fail('That code has run out. Ask for a new one.');

  if (!codeMatches(userId, code, latest.codeHash)) {
    // Count the try first, atomically, so parallel guesses can't get extra tries.
    const { count } = await prisma.emailCode.updateMany({
      where: { id: latest.id, attempts: { lt: MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    const left = MAX_ATTEMPTS - latest.attempts - 1;
    if (!count || left <= 0) throw fail('Too many wrong tries. Ask for a new code.', 429);
    throw fail(`That code isn't right. ${left} ${left === 1 ? 'try' : 'tries'} left.`);
  }

  // Single use: only one request can mark it used.
  const { count } = await prisma.emailCode.updateMany({ where: { id: latest.id, usedAt: null }, data: { usedAt: new Date() } });
  if (!count) throw fail('Ask for a new code.');
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } }),
    prisma.emailCode.deleteMany({ where: { userId } }),
  ]);
}
