import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth } from '../middleware/security.js';
import { isoDate } from '../schemas.js';
import { shiftsWithPay } from '../lib/shiftData.js';
import {
  addDays, todayUK, rateOn, bankHolidays, estimateTakeHome, checkMinimumWage,
  taxYearOf, monthStart, monthEnd, addMonths, weekStartOn, payPeriodFor, nextPeriod, paydayFor,
} from '../pay/index.js';

export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);

const querySchema = z.object({
  period: z.enum(['week', 'month', 'taxyear']).default('month'),
  // "As of" date; normally today. Totals are "so far": up to and including this date.
  date: isoDate.optional(),
});

const CHART_WEEKS = 8;
const CHART_MONTHS = 6;
const PAYDAY_LOOKBACK_DAYS = 130; // far enough back for monthly pay in arrears
const LOOKAHEAD_DAYS = 70;

const inRange = (s, r) => s.date >= r.start && s.date <= r.end;
const sum = (shifts) =>
  shifts.reduce((t, s) => ({ minutes: t.minutes + s.minutes, grossPence: t.grossPence + s.grossPence }), { minutes: 0, grossPence: 0 });

// Take-home for a date range, estimated per job and per pay period, then shared out by the
// part of each period's pay that falls in the range (a weekly job's week can straddle a month).
function takeHomeFor(range, shifts, jobs) {
  const out = { takeHomePence: 0, taxPence: 0, niPence: 0, pensionPence: 0, problems: [] };
  for (const job of jobs.values()) {
    const mine = shifts.filter((s) => s.jobId === job.id);
    if (!mine.some((s) => inRange(s, range))) continue;
    for (let p = payPeriodFor(job, range.start); p.start <= range.end; p = nextPeriod(job, p)) {
      const periodGross = sum(mine.filter((s) => inRange(s, p))).grossPence;
      const partGross = sum(mine.filter((s) => inRange(s, p) && inRange(s, range))).grossPence;
      if (!partGross) continue;
      const est = estimateTakeHome(periodGross, job);
      if (est.error) {
        if (!out.problems.some((x) => x.jobId === job.id)) out.problems.push({ jobId: job.id, employer: job.employer, error: est.error });
        continue;
      }
      const share = (v) => Math.round((v * partGross) / periodGross);
      out.takeHomePence += share(est.takeHomePence);
      out.taxPence += share(est.taxPence);
      out.niPence += share(est.niPence);
      out.pensionPence += share(est.pensionPence);
    }
  }
  return out;
}

function summary(range, soFar, shifts, jobs) {
  const r = { start: range.start, end: soFar };
  const list = shifts.filter((s) => inRange(s, r));
  return { ...range, ...sum(list), jobCount: new Set(list.map((s) => s.jobId)).size, estimate: takeHomeFor(r, shifts, jobs) };
}

// Next paydays: for each job, the first periods paid on or after `date` that have logged pay.
function upcomingPaydays(date, shifts, jobs) {
  const holidays = bankHolidays();
  const out = [];
  for (const job of jobs.values()) {
    const mine = shifts.filter((s) => s.jobId === job.id);
    let found = 0;
    for (let p = payPeriodFor(job, addDays(date, -PAYDAY_LOOKBACK_DAYS)); p.start <= addDays(date, LOOKAHEAD_DAYS) && found < 2; p = nextPeriod(job, p)) {
      const payday = paydayFor(job, p, holidays);
      if (payday < date) continue;
      const pay = sum(mine.filter((s) => inRange(s, p)));
      if (!pay.grossPence) continue;
      const est = estimateTakeHome(pay.grossPence, job);
      out.push({
        jobId: job.id, payday, periodStart: p.start, periodEnd: p.end, ...pay,
        takeHomePence: est.error ? null : est.takeHomePence,
      });
      found++;
    }
  }
  return out.sort((a, b) => a.payday.localeCompare(b.payday)).slice(0, 4);
}

// Minimum wage: each current job's rate today, and every rate actually used in the range.
function minimumWageWarnings(user, date, range, shifts, jobs) {
  const seen = new Map();
  const check = (job, ratePence, on) => {
    const w = ratePence != null && checkMinimumWage(ratePence, user, on);
    const key = `${job.id}|${ratePence}`;
    if (w && !seen.has(key)) seen.set(key, { jobId: job.id, employer: job.employer, date: on, ...w });
  };
  for (const job of jobs.values()) if (job.status === 'CURRENT') check(job, rateOn(job.rates, date), date);
  for (const s of shifts.filter((x) => inRange(x, range))) check(jobs.get(s.jobId), s.ratePence, s.date);
  return [...seen.values()];
}

dashboardRouter.get('/', async (req, res) => {
  const q = parse(querySchema, req.query);
  const date = q.date ?? todayUK();
  const user = await prisma.user.findUnique({ where: { id: req.session.userId } });

  const week = { start: weekStartOn(date, user.weekStartDay) };
  week.end = addDays(week.start, 6);
  const month = { start: monthStart(date), end: monthEnd(date) };
  const taxYear = taxYearOf(date);
  const selected = { week, month, taxyear: taxYear }[q.period];

  const chartFrom = { weeks: addDays(week.start, -7 * (CHART_WEEKS - 1)), months: addMonths(month.start, -(CHART_MONTHS - 1)) };
  const from = [taxYear.start, chartFrom.weeks, chartFrom.months, addDays(date, -PAYDAY_LOOKBACK_DAYS)].sort()[0];
  const to = [taxYear.end, addDays(date, LOOKAHEAD_DAYS)].sort().at(-1);
  const { shifts, jobs } = await shiftsWithPay(user.id, from, to);

  const weeks = Array.from({ length: CHART_WEEKS }, (_, i) => {
    const start = addDays(chartFrom.weeks, 7 * i);
    const list = shifts.filter((s) => inRange(s, { start, end: addDays(start, 6) }));
    const byJob = {};
    for (const s of list) byJob[s.jobId] = (byJob[s.jobId] ?? 0) + s.minutes;
    return { start, ...sum(list), byJob };
  });
  const months = Array.from({ length: CHART_MONTHS }, (_, i) => {
    const start = addMonths(chartFrom.months, i);
    return { month: start.slice(0, 7), ...sum(shifts.filter((s) => inRange(s, { start, end: monthEnd(start) }))) };
  });

  const usedJobIds = new Set(shifts.map((s) => s.jobId));
  res.json({
    date,
    weekStartDay: user.weekStartDay,
    period: { kind: q.period, ...summary(selected, date, shifts, jobs) },
    taxYear: summary(taxYear, date, shifts, jobs),
    paydays: upcomingPaydays(date, shifts, jobs),
    warnings: minimumWageWarnings(user, date, selected, shifts, jobs),
    charts: { weeks, months },
    comingUp: shifts.filter((s) => s.date >= date).slice(0, 3),
    jobs: [...jobs.values()]
      .filter((j) => j.status === 'CURRENT' || usedJobIds.has(j.id))
      .map((j) => ({ id: j.id, employer: j.employer, colorIndex: j.colorIndex })),
    hasAnyShifts: (await prisma.shift.count({ where: { job: { userId: user.id } } })) > 0,
  });
});
