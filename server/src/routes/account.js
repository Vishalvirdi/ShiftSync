import { Router } from 'express';
import argon2 from 'argon2';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth, requireLogin } from '../middleware/security.js';
import { exportLimiter, deleteAccountLimiter } from '../middleware/rateLimits.js';
import { HttpError } from '../lib/errors.js';
import { buildExport } from '../account/export.js';
import { deleteAccountSchema } from '../schemas.js';

export const accountRouter = Router();
accountRouter.use(requireLogin);

// GET /api/account/export: a ZIP of everything (payslip files decrypted, data as CSV).
accountRouter.get('/export', requireAuth, exportLimiter, async (req, res) => {
  const { fileName, zip } = await buildExport(req.session.userId);
  res.set({
    'Content-Type': 'application/zip',
    'Content-Length': String(zip.length),
    'Content-Disposition': `attachment; filename="${fileName}"`,
  });
  res.end(zip);
});

// DELETE /api/account { password }: deletes the account and everything in it.
// The database cascades from User to jobs, shifts, rates, payslips (with their encrypted files),
// pension, tasks, calendar link and HMRC tokens. Every session for the account is ended too.
accountRouter.delete('/', deleteAccountLimiter, async (req, res) => {
  const { password } = parse(deleteAccountSchema, req.body);
  const userId = req.session.userId;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new HttpError(401, 'Please log in');
  if (!(await argon2.verify(user.passwordHash, password))) {
    throw new HttpError(400, 'Invalid request', [{ path: 'password', message: 'That password is wrong' }]);
  }

  await prisma.$transaction([
    prisma.$executeRaw`DELETE FROM "session" WHERE sess->>'userId' = ${userId}`,
    prisma.user.delete({ where: { id: userId } }),
  ]);

  req.session.destroy(() => {
    res.clearCookie('sid');
    res.status(204).end();
  });
});
