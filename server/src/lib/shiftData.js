import { prisma } from '../db.js';
import { toDbDate, fromDbDate, jobStatus } from './dates.js';
import { toPayJob } from './payJobs.js';
import { parseTime, formatTime, weekStart, isNightShift, payShifts, bankHolidays } from '../pay/index.js';

// Shift rows <-> API shape ("HH:mm" times, "YYYY-MM-DD" dates).
export const fromDb = (s) => ({
  id: s.id,
  jobId: s.jobId,
  date: fromDbDate(s.date),
  start: formatTime(s.startMins),
  end: formatTime(s.endMins),
  breakMins: s.breakMins,
  notes: s.notes,
  source: s.source,
});

export const toDb = (s) => ({
  ...(s.jobId !== undefined && { jobId: s.jobId }),
  ...(s.date !== undefined && { date: toDbDate(s.date) }),
  ...(s.start !== undefined && { startMins: parseTime(s.start) }),
  ...(s.end !== undefined && { endMins: parseTime(s.end) }),
  ...(s.breakMins !== undefined && { breakMins: s.breakMins }),
  ...(s.notes !== undefined && { notes: s.notes || null }),
});

// The user's jobs, keyed by id, in the shape the pay code uses plus what the UI needs.
export async function userJobs(userId) {
  const jobs = await prisma.job.findMany({
    where: { userId },
    include: { payRates: true },
    orderBy: [{ startDate: 'desc' }, { createdAt: 'asc' }],
  });
  return new Map(
    jobs.map((j) => [
      j.id,
      {
        ...toPayJob(j),
        employer: j.employer,
        colorIndex: j.colorIndex,
        status: jobStatus(fromDbDate(j.endDate)),
        payFrequency: j.payFrequency,
        paydayRule: j.paydayRule,
        arrearsPeriods: j.arrearsPeriods,
        taxCode: j.taxCode,
        pensionMethod: j.pensionMethod,
        pensionPercentBp: j.pensionPercentBp,
      },
    ]),
  );
}

// The user's shifts with dates in [from, to].
export async function userShifts(userId, from, to) {
  const rows = await prisma.shift.findMany({
    where: { job: { userId }, date: { gte: toDbDate(from), lte: toDbDate(to) } },
    orderBy: [{ date: 'asc' }, { startMins: 'asc' }],
  });
  return rows.map(fromDb);
}

// Shifts dated [from, to] with pay. Loads from the Monday before `from` so weekly overtime is right.
// extra: unsaved shifts to include (e.g. a preview); they replace saved ones with the same id.
export async function shiftsWithPay(userId, from, to, extra = [], jobs) {
  const [jobMap, loaded] = await Promise.all([jobs ?? userJobs(userId), userShifts(userId, weekStart(from), to)]);
  const all = [...loaded.filter((s) => !extra.some((e) => e.id === s.id)), ...extra];
  const pay = payShifts(all, jobMap, bankHolidays());
  return { jobs: jobMap, shifts: all.map((s) => ({ ...s, ...pay.get(s.id), nightShift: isNightShift(s) })) };
}
