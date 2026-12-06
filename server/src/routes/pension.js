import { Router } from 'express';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth } from '../middleware/security.js';
import { HttpError, notFound } from '../lib/errors.js';
import { fromDbDate, toDbDate, todayUK } from '../lib/dates.js';
import { pensionSchemeSchema, potValueSchema } from '../schemas.js';
import { NEST_URL, pensionSeries, reminderDue, totalsOf } from '../pension/calc.js';

export const pensionRouter = Router();
pensionRouter.use(requireAuth);

const JOB_SELECT = { id: true, employer: true, colorIndex: true, pensionMethod: true, pensionPercentBp: true, endDate: true };

async function ownJob(req) {
  const job = await prisma.job.findFirst({ where: { id: req.params.jobId, userId: req.session.userId }, select: JOB_SELECT });
  if (!job) throw notFound();
  return job;
}

const linkFor = (s) => s.websiteUrl ?? (/^nest$/i.test(s.provider.trim()) ? NEST_URL : null);

function schemeDto(job, scheme, contributions, today) {
  const cs = contributions.map((c) => ({
    payslipId: c.payslipId,
    date: fromDbDate(c.date),
    employeePence: c.employeePence,
    employerPence: c.employerPence,
    reliefPence: c.reliefPence,
  }));
  const pots = (scheme?.potValues ?? []).map((p) => ({ id: p.id, date: fromDbDate(p.date), valuePence: p.valuePence }));
  pots.sort((a, b) => (a.date < b.date ? 1 : -1)); // newest first
  const totals = totalsOf(cs);
  const latestPot = pots[0] ?? null;
  return {
    jobId: job.id,
    employer: job.employer,
    colorIndex: job.colorIndex,
    method: job.pensionMethod,
    percentBp: job.pensionPercentBp,
    scheme: scheme
      ? { id: scheme.id, provider: scheme.provider, websiteUrl: scheme.websiteUrl, link: linkFor(scheme), employerPercentBp: scheme.employerPercentBp }
      : null,
    totals,
    latestPot,
    growthPence: latestPot ? latestPot.valuePence - totals.totalPence : null,
    reminderDue: !!scheme && reminderDue(latestPot, today),
    potValues: pots,
    contributions: cs.sort((a, b) => (a.date < b.date ? 1 : -1)),
    series: pensionSeries(cs, pots, today),
  };
}

// Every job with a pension (set up, or with contributions from payslips, or a pension method set).
async function pensionsFor(userId, today = todayUK()) {
  const jobs = await prisma.job.findMany({
    where: { userId },
    select: { ...JOB_SELECT, pensionScheme: { include: { potValues: true } }, contributions: true },
    orderBy: [{ startDate: 'desc' }, { createdAt: 'asc' }],
  });
  return jobs
    .filter((j) => j.pensionScheme || j.contributions.length || j.pensionMethod !== 'NONE')
    .map((j) => schemeDto(j, j.pensionScheme, j.contributions, today));
}

pensionRouter.get('/', async (req, res) => {
  res.json({ pensions: await pensionsFor(req.session.userId) });
});

// Small list for the Home banner: schemes whose pot value is due for an update.
pensionRouter.get('/reminders', async (req, res) => {
  const today = todayUK();
  const schemes = await prisma.pensionScheme.findMany({
    where: { job: { userId: req.session.userId } },
    include: { job: { select: { id: true, employer: true } }, potValues: { orderBy: { date: 'desc' }, take: 1 } },
  });
  const due = schemes
    .map((s) => ({ s, last: s.potValues[0] ? { date: fromDbDate(s.potValues[0].date), valuePence: s.potValues[0].valuePence } : null }))
    .filter(({ last }) => reminderDue(last, today))
    .map(({ s, last }) => ({ jobId: s.job.id, employer: s.job.employer, provider: s.provider, link: linkFor(s), lastPot: last }));
  res.json({ reminders: due });
});

// Set up or change the scheme for a job.
pensionRouter.put('/:jobId/scheme', async (req, res) => {
  const job = await ownJob(req);
  const data = parse(pensionSchemeSchema, req.body);
  await prisma.pensionScheme.upsert({ where: { jobId: job.id }, create: { jobId: job.id, ...data }, update: data });
  res.json({ pensions: await pensionsFor(req.session.userId) });
});

// Stop tracking: removes the scheme and its pot values (payslip contributions stay with the payslips).
pensionRouter.delete('/:jobId/scheme', async (req, res) => {
  const job = await ownJob(req);
  await prisma.pensionScheme.deleteMany({ where: { jobId: job.id } });
  res.status(204).end();
});

// Pot value on a date. The same date again replaces it.
pensionRouter.post('/:jobId/pots', async (req, res) => {
  const job = await ownJob(req);
  const { date, valuePence } = parse(potValueSchema, req.body);
  if (date > todayUK()) throw new HttpError(400, 'Invalid request', [{ path: 'date', message: "Pick today or an earlier date" }]);
  const scheme = await prisma.pensionScheme.findUnique({ where: { jobId: job.id } });
  if (!scheme) throw new HttpError(400, 'Set up the pension for this job first');
  await prisma.potValue.upsert({
    where: { schemeId_date: { schemeId: scheme.id, date: toDbDate(date) } },
    create: { schemeId: scheme.id, date: toDbDate(date), valuePence },
    update: { valuePence },
  });
  res.status(201).json({ pensions: await pensionsFor(req.session.userId) });
});

pensionRouter.delete('/pots/:id', async (req, res) => {
  const pot = await prisma.potValue.findFirst({ where: { id: req.params.id, scheme: { job: { userId: req.session.userId } } } });
  if (!pot) throw notFound();
  await prisma.potValue.delete({ where: { id: pot.id } });
  res.status(204).end();
});
