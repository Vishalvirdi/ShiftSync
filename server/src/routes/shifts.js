import { Router } from 'express';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth } from '../middleware/security.js';
import { HttpError, notFound } from '../lib/errors.js';
import { toDbDate, fromDbDate } from '../lib/dates.js';
import { toPayJob } from '../lib/payJobs.js';
import {
  ShiftError, parseTime, formatTime, addDays, daysBetween, weekStart, isNightShift, shiftMinutes,
  payShifts, shiftInterval, bankHolidays,
} from '../pay/index.js';
import { createShiftSchema, updateShiftSchema, previewShiftSchema, rangeSchema, copyWeekSchema } from '../schemas.js';

export const shiftsRouter = Router();
shiftsRouter.use(requireAuth);

const MAX_RANGE_DAYS = 400;

// ---------- helpers ----------

const fromDb = (s) => ({
  id: s.id,
  jobId: s.jobId,
  date: fromDbDate(s.date),
  start: formatTime(s.startMins),
  end: formatTime(s.endMins),
  breakMins: s.breakMins,
  notes: s.notes,
  source: s.source,
});

const toDb = (s) => ({
  ...(s.jobId !== undefined && { jobId: s.jobId }),
  ...(s.date !== undefined && { date: toDbDate(s.date) }),
  ...(s.start !== undefined && { startMins: parseTime(s.start) }),
  ...(s.end !== undefined && { endMins: parseTime(s.end) }),
  ...(s.breakMins !== undefined && { breakMins: s.breakMins }),
  ...(s.notes !== undefined && { notes: s.notes || null }),
});

// Turn a pay-rule problem into a 400 on the right field.
function badShift(err) {
  if (err instanceof ShiftError) {
    return new HttpError(400, 'Invalid request', [{ path: err.field === 'time' ? 'start' : err.field, message: err.message }]);
  }
  return err;
}

async function userJobs(userId) {
  const jobs = await prisma.job.findMany({ where: { userId }, include: { payRates: true } });
  return new Map(jobs.map((j) => [j.id, { ...toPayJob(j), employer: j.employer }]));
}

// The user's shifts with dates in [from, to].
async function userShifts(userId, from, to) {
  const rows = await prisma.shift.findMany({
    where: { job: { userId }, date: { gte: toDbDate(from), lte: toDbDate(to) } },
    orderBy: [{ date: 'asc' }, { startMins: 'asc' }],
  });
  return rows.map(fromDb);
}

// Shifts in [from, to] with pay. Loads from the Monday before `from`, so weekly overtime is right.
async function shiftsWithPay(userId, from, to, extra = []) {
  const [jobs, loaded] = await Promise.all([userJobs(userId), userShifts(userId, weekStart(from), to)]);
  const all = [...loaded.filter((s) => !extra.some((e) => e.id === s.id)), ...extra];
  const pay = payShifts(all, jobs, bankHolidays());
  return { jobs, shifts: all.map((s) => ({ ...s, ...pay.get(s.id), nightShift: isNightShift(s) })) };
}

// The job must be the user's, and the shift must fall inside the job's dates.
function checkJobDates(job, shift) {
  if (!job) throw new HttpError(400, 'Invalid request', [{ path: 'jobId', message: 'Pick one of your jobs' }]);
  if (shift.date < job.startDate) {
    throw new HttpError(400, 'Invalid request', [{ path: 'date', message: `This job started on ${job.startDate}` }]);
  }
  if (job.endDate && shift.date > job.endDate) {
    throw new HttpError(400, 'Invalid request', [{ path: 'date', message: `This job ended on ${job.endDate}` }]);
  }
}

// No two of your shifts can overlap in time (any job). ignoreId: the shift being edited.
async function checkNoOverlap(userId, shift, ignoreId, jobs) {
  const [a0, a1] = shiftInterval(shift);
  const nearby = await userShifts(userId, addDays(shift.date, -1), addDays(shift.date, 1));
  const clash = nearby.find((s) => {
    if (s.id === ignoreId) return false;
    const [b0, b1] = shiftInterval(s);
    return a0 < b1 && b0 < a1;
  });
  if (clash) {
    const name = jobs.get(clash.jobId)?.employer ?? 'another job';
    throw new HttpError(409, `This overlaps your ${name} shift on ${clash.date}, ${clash.start}–${clash.end}`);
  }
}

async function findOwnShift(req) {
  const row = await prisma.shift.findFirst({ where: { id: req.params.id, job: { userId: req.session.userId } } });
  if (!row) throw notFound();
  return fromDb(row);
}

// Validate a complete shift (new or edited) and work out its pay.
async function validateShift(userId, shift, ignoreId) {
  const jobs = await userJobs(userId);
  checkJobDates(jobs.get(shift.jobId), shift);
  try {
    shiftMinutes(shift);
  } catch (err) {
    throw badShift(err);
  }
  await checkNoOverlap(userId, shift, ignoreId, jobs);
  return jobs;
}

async function payFor(userId, shift) {
  const probe = { ...shift, id: shift.id ?? '__new__' };
  const { shifts } = await shiftsWithPay(userId, shift.date, shift.date, [probe]);
  const { id, ...rest } = shifts.find((s) => s.id === probe.id);
  return shift.id ? { id, ...rest } : rest;
}

function totals(shifts) {
  return shifts.reduce((t, s) => ({ minutes: t.minutes + s.minutes, grossPence: t.grossPence + s.grossPence }), {
    minutes: 0,
    grossPence: 0,
  });
}

// ---------- routes ----------

// GET /api/shifts?from=YYYY-MM-DD&to=YYYY-MM-DD
shiftsRouter.get('/', async (req, res) => {
  const { from, to } = parse(rangeSchema, req.query);
  if (daysBetween(from, to) > MAX_RANGE_DAYS) {
    throw new HttpError(400, 'Invalid request', [{ path: 'to', message: `At most ${MAX_RANGE_DAYS} days at a time` }]);
  }
  const { shifts } = await shiftsWithPay(req.session.userId, from, to);
  const inRange = shifts.filter((s) => s.date >= from && s.date <= to);
  const hasAnyShifts = inRange.length > 0 || (await prisma.shift.count({ where: { job: { userId: req.session.userId } } })) > 0;
  res.json({ from, to, shifts: inRange, totals: totals(inRange), hasAnyShifts });
});

// Live estimate for the add/edit form. Nothing is saved.
shiftsRouter.post('/preview', async (req, res) => {
  const { ignoreId, notes, ...shift } = parse(previewShiftSchema, req.body);
  const jobs = await userJobs(req.session.userId);
  checkJobDates(jobs.get(shift.jobId), shift);
  try {
    shiftMinutes(shift);
    const pay = await payFor(req.session.userId, { ...shift, id: ignoreId });
    res.json({ minutes: pay.minutes, grossPence: pay.grossPence, ratePence: pay.ratePence, nightShift: pay.nightShift });
  } catch (err) {
    throw badShift(err);
  }
});

shiftsRouter.post('/', async (req, res) => {
  const shift = parse(createShiftSchema, req.body);
  await validateShift(req.session.userId, shift);
  const row = await prisma.shift.create({ data: { ...toDb(shift), source: 'MANUAL' } });
  res.status(201).json({ shift: await payFor(req.session.userId, fromDb(row)) });
});

// Copy every shift from one week into another (e.g. last week's rota into this week).
// Shifts that would overlap, or fall outside a job's dates, are skipped.
shiftsRouter.post('/copy-week', async (req, res) => {
  const body = parse(copyWeekSchema, req.body);
  const from = weekStart(body.from);
  const to = weekStart(body.to);
  if (from === to) throw new HttpError(400, 'Pick a different week to copy into');

  const userId = req.session.userId;
  const offset = daysBetween(from, to);
  const source = await userShifts(userId, from, addDays(from, 6));
  const jobs = await userJobs(userId);
  let copied = 0;
  let skipped = 0;

  for (const s of source) {
    const shift = { jobId: s.jobId, date: addDays(s.date, offset), start: s.start, end: s.end, breakMins: s.breakMins, notes: s.notes };
    try {
      checkJobDates(jobs.get(shift.jobId), shift);
      await checkNoOverlap(userId, shift, null, jobs);
      await prisma.shift.create({ data: { ...toDb(shift), source: 'MANUAL' } });
      copied++;
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      skipped++;
    }
  }
  res.status(201).json({ copied, skipped });
});

shiftsRouter.get('/:id', async (req, res) => {
  res.json({ shift: await payFor(req.session.userId, await findOwnShift(req)) });
});

shiftsRouter.patch('/:id', async (req, res) => {
  const existing = await findOwnShift(req);
  const patch = parse(updateShiftSchema, req.body);
  const merged = { ...existing, ...patch };
  await validateShift(req.session.userId, merged, existing.id);
  const row = await prisma.shift.update({ where: { id: existing.id }, data: toDb(patch) });
  res.json({ shift: await payFor(req.session.userId, fromDb(row)) });
});

shiftsRouter.delete('/:id', async (req, res) => {
  const shift = await findOwnShift(req);
  await prisma.shift.delete({ where: { id: shift.id } });
  res.status(204).end();
});
