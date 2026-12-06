import { Router } from 'express';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth } from '../middleware/security.js';
import { HttpError, notFound } from '../lib/errors.js';
import { todayUK, toDbDate, fromDbDate, jobStatus } from '../lib/dates.js';
import { jobStats, EMPTY_STATS } from '../lib/jobStats.js';
import { createJobSchema, updateJobSchema, jobSchema, addRateSchema } from '../schemas.js';
import { EXTRA_FIELDS } from '../lib/payJobs.js';
import { formatTime } from '../pay/index.js';
import { syncJobContributions } from '../pension/sync.js';

export const jobsRouter = Router();
jobsRouter.use(requireAuth);

const DATE_FIELDS = ['startDate', 'endDate'];

const statusFor = jobStatus;

function toDto(job, today = todayUK()) {
  const rates = [...job.payRates]
    .sort((a, b) => b.effectiveFrom - a.effectiveFrom)
    .map((r) => ({ id: r.id, ratePence: r.ratePence, effectiveFrom: fromDbDate(r.effectiveFrom) }));
  // Rate in force today; for a job that hasn't started yet, its first rate.
  const current = rates.find((r) => r.effectiveFrom <= today) ?? rates.at(-1) ?? null;

  return {
    id: job.id,
    employer: job.employer,
    title: job.title,
    colorIndex: job.colorIndex,
    startDate: fromDbDate(job.startDate),
    endDate: fromDbDate(job.endDate),
    status: statusFor(fromDbDate(job.endDate), today),
    payFrequency: job.payFrequency,
    paydayRule: job.paydayRule,
    arrearsPeriods: job.arrearsPeriods,
    taxCode: job.taxCode,
    pensionMethod: job.pensionMethod,
    pensionPercentBp: job.pensionPercentBp,
    ...Object.fromEntries(EXTRA_FIELDS.map((k) => [k, job[k]])),
    currentRatePence: current?.ratePence ?? null,
    currentRateId: current?.id ?? null,
    rates,
  };
}

function toDbFields(fields) {
  const out = { ...fields };
  for (const k of DATE_FIELDS) if (k in out) out[k] = out[k] ? toDbDate(out[k]) : null;
  return out;
}

// Every lookup is scoped to the logged-in user: someone else's job is a plain 404.
async function findOwnJob(req) {
  const job = await prisma.job.findFirst({
    where: { id: req.params.id, userId: req.session.userId },
    include: { payRates: true },
  });
  if (!job) throw notFound();
  return job;
}

jobsRouter.get('/', async (req, res) => {
  const jobs = await prisma.job.findMany({
    where: { userId: req.session.userId },
    include: {
      payRates: true,
      // The latest shift gives the "usual" times to pre-fill the add-shift form.
      shifts: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 1 },
    },
    // Oldest-added first when start dates tie, so the order (and the default job in forms) is stable.
    orderBy: [{ startDate: 'desc' }, { createdAt: 'asc' }],
  });
  const today = todayUK();
  const earliest = jobs.map((j) => fromDbDate(j.startDate)).sort()[0];
  const stats = await jobStats(req.session.userId, earliest, today);
  const list = jobs.map((j) => {
    const last = j.shifts[0];
    return {
      ...toDto(j, today),
      stats: stats.get(j.id) ?? EMPTY_STATS,
      usualShift: last ? { start: formatTime(last.startMins), end: formatTime(last.endMins), breakMins: last.breakMins } : null,
    };
  });
  // Current jobs first (status is worked out from today's date, so sort here, not in SQL).
  list.sort((a, b) => (a.status === b.status ? 0 : a.status === 'CURRENT' ? -1 : 1));
  res.json({ jobs: list });
});

jobsRouter.post('/', async (req, res) => {
  const { initialRatePence, ...fields } = parse(createJobSchema, req.body);
  const userId = req.session.userId;
  const colorIndex = await prisma.job.count({ where: { userId } });

  const job = await prisma.job.create({
    data: {
      ...toDbFields(fields),
      userId,
      colorIndex,
      status: statusFor(fields.endDate),
      payRates: { create: { ratePence: initialRatePence, effectiveFrom: toDbDate(fields.startDate) } },
    },
    include: { payRates: true },
  });
  res.status(201).json({ job: toDto(job) });
});

jobsRouter.get('/:id', async (req, res) => {
  const job = await findOwnJob(req);
  const stats = await jobStats(req.session.userId, fromDbDate(job.startDate));
  res.json({ job: { ...toDto(job), stats: stats.get(job.id) ?? EMPTY_STATS } });
});

jobsRouter.patch('/:id', async (req, res) => {
  const job = await findOwnJob(req);
  const patch = parse(updateJobSchema, req.body);

  const { rates, currentRatePence, currentRateId, id, colorIndex, status, ...stored } = toDto(job);
  const merged = parse(jobSchema, { ...stored, ...patch });

  // Rates are never edited, so the start date can't move past the first rate.
  const firstRate = rates.at(-1);
  if (firstRate && merged.startDate > firstRate.effectiveFrom) {
    throw new HttpError(400, 'Invalid request', [
      { path: 'startDate', message: `Start date can't be after the first pay rate (${firstRate.effectiveFrom})` },
    ]);
  }

  // Shifts must stay inside the job's dates, so it can't end before its last shift (or start after its first).
  const bounds = await prisma.shift.aggregate({ where: { jobId: job.id }, _min: { date: true }, _max: { date: true } });
  const firstShift = fromDbDate(bounds._min.date);
  const lastShift = fromDbDate(bounds._max.date);
  if (merged.endDate && lastShift && merged.endDate < lastShift) {
    throw new HttpError(400, 'Invalid request', [
      { path: 'endDate', message: `You have a shift on ${lastShift}. Delete it, or end the job on or after that date.` },
    ]);
  }
  if (firstShift && merged.startDate > firstShift) {
    throw new HttpError(400, 'Invalid request', [
      { path: 'startDate', message: `You have a shift on ${firstShift}, before this start date.` },
    ]);
  }

  const updated = await prisma.job.update({
    where: { id: job.id },
    data: { ...toDbFields(patch), status: statusFor(merged.endDate) },
    include: { payRates: true },
  });
  if (patch.pensionMethod && patch.pensionMethod !== job.pensionMethod) await syncJobContributions(job.id);
  res.json({ job: toDto(updated) });
});

jobsRouter.delete('/:id', async (req, res) => {
  const job = await findOwnJob(req);
  await prisma.job.delete({ where: { id: job.id } });
  res.status(204).end();
});

// A pay change adds a new row from a date. Old rows stay as they are, so old shifts keep old rates.
jobsRouter.post('/:id/rates', async (req, res) => {
  const job = await findOwnJob(req);
  const { ratePence, effectiveFrom } = parse(addRateSchema, req.body);

  const start = fromDbDate(job.startDate);
  if (effectiveFrom < start) {
    throw new HttpError(400, 'Invalid request', [
      { path: 'effectiveFrom', message: `Pick a date on or after the job started (${start})` },
    ]);
  }
  if (job.payRates.some((r) => fromDbDate(r.effectiveFrom) === effectiveFrom)) {
    throw new HttpError(409, 'There is already a rate starting on that date');
  }

  await prisma.payRate.create({ data: { jobId: job.id, ratePence, effectiveFrom: toDbDate(effectiveFrom) } });
  res.status(201).json({ job: toDto(await findOwnJob(req)) });
});
