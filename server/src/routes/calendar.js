import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import ical from 'ical-generator';
import { rateLimit } from 'express-rate-limit';
import { prisma } from '../db.js';
import { requireAuth } from '../middleware/security.js';
import { todayUK } from '../lib/dates.js';
import { shiftsWithPay } from '../lib/shiftData.js';
import { addDays, londonInstant, parseTime } from '../pay/index.js';

const DAYS_BACK = 30;
const DAYS_AHEAD = 180;

const hash = (token) => createHash('sha256').update(token).digest('hex');
const feedUrl = (req, token) => `${req.protocol}://${req.host}/ics/${token}.ics`;

// ---------- settings: /api/calendar (logged in) ----------
export const calendarRouter = Router();
calendarRouter.use(requireAuth);

calendarRouter.get('/', async (req, res) => {
  const t = await prisma.icsToken.findUnique({ where: { userId: req.session.userId } });
  // The link itself can't be shown again: only its hash is stored.
  res.json({ enabled: !!t, createdAt: t?.createdAt ?? null });
});

// New link. Replaces any old one, which stops working straight away.
calendarRouter.post('/', async (req, res) => {
  const token = randomBytes(32).toString('base64url');
  const userId = req.session.userId;
  const t = await prisma.icsToken.upsert({
    where: { userId },
    create: { userId, tokenHash: hash(token) },
    update: { tokenHash: hash(token), createdAt: new Date() },
  });
  res.status(201).json({ enabled: true, createdAt: t.createdAt, url: feedUrl(req, token) });
});

calendarRouter.delete('/', async (req, res) => {
  await prisma.icsToken.deleteMany({ where: { userId: req.session.userId } });
  res.status(204).end();
});

// ---------- the feed itself: GET /ics/:token.ics (no login; the token is the key) ----------
export const icsFeedLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).type('text').send('Too many requests'),
});

export async function icsFeed(req, res) {
  const token = String(req.params.token || '');
  const found = /^[A-Za-z0-9_-]{43}$/.test(token)
    ? await prisma.icsToken.findUnique({ where: { tokenHash: hash(token) } })
    : null;
  if (!found) return res.status(404).type('text').send('Not found');

  const today = todayUK();
  const [{ shifts }, jobs] = await Promise.all([
    shiftsWithPay(found.userId, addDays(today, -DAYS_BACK), addDays(today, DAYS_AHEAD)),
    prisma.job.findMany({ where: { userId: found.userId }, select: { id: true, employer: true, title: true } }),
  ]);
  const byId = new Map(jobs.map((j) => [j.id, j]));

  const cal = ical({ name: 'ShiftSync shifts', prodId: { company: 'ShiftSync', product: 'shifts', language: 'EN' }, ttl: 60 * 60 });
  for (const s of shifts.filter((x) => x.date >= addDays(today, -DAYS_BACK))) {
    const job = byId.get(s.jobId);
    const startMins = parseTime(s.start);
    const endMins = parseTime(s.end);
    const endDate = endMins <= startMins ? addDays(s.date, 1) : s.date;
    cal.createEvent({
      id: `${s.id}@shiftsync`,
      start: new Date(londonInstant(s.date, startMins)),
      end: new Date(londonInstant(endDate, endMins)),
      summary: `${job?.employer ?? 'Shift'} shift`,
      description: [job?.title, s.breakMins ? `${s.breakMins} min unpaid break` : null, s.notes].filter(Boolean).join(' · '),
    });
  }

  res.set({
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'inline; filename="shiftsync.ics"',
    'Cache-Control': 'private, max-age=300',
  });
  res.send(cal.toString());
}
