import { ShiftError, parseTime, weekStart } from './time.js';
import { paidMinuteTimeline, shiftSpan, isSunday } from './shift.js';
import { rateOn } from './rates.js';

const BASE = 10_000; // multipliers are basis points: 15000 = time and a half

// Optional extras on a job (null = not used):
// sundayMultiplierBp, bankHolidayMultiplierBp,
// nightMultiplierBp with nightStartMins/nightEndMins (e.g. 22:00–06:00),
// overtimeAfterMins (per week, Monday to Sunday) with overtimeMultiplierBp.
// When several apply to the same minute, the highest wins; they never stack.

function inNightWindow(mins, start, end) {
  return start <= end ? mins >= start && mins < end : mins >= start || mins < end;
}

// Multiplier for each paid minute, before overtime.
export function extrasFor(shift, job, bankHolidays = new Set()) {
  return paidMinuteTimeline(shift).map(({ date, mins }) => {
    let m = BASE;
    if (job.sundayMultiplierBp && isSunday(date)) m = Math.max(m, job.sundayMultiplierBp);
    if (job.bankHolidayMultiplierBp && bankHolidays.has(date)) m = Math.max(m, job.bankHolidayMultiplierBp);
    if (job.nightMultiplierBp && inNightWindow(mins, job.nightStartMins ?? 1320, job.nightEndMins ?? 360)) {
      m = Math.max(m, job.nightMultiplierBp);
    }
    return m;
  });
}

// Pay for one shift, rounded once to the nearest penny (halves round up).
// overtimeFrom: how many of this shift's paid minutes fall before the weekly overtime line.
export function grossPence(shift, job, { bankHolidays, overtimeFrom = Infinity } = {}) {
  const ratePence = rateOn(job.rates, shift.date);
  if (ratePence == null) throw new ShiftError('date', 'There is no pay rate for this date (is it before the job started?)');

  const mults = extrasFor(shift, job, bankHolidays);
  let sum = 0;
  mults.forEach((m, i) => {
    sum += i >= overtimeFrom ? Math.max(m, job.overtimeMultiplierBp) : m;
  });
  return {
    minutes: mults.length,
    ratePence,
    basePence: Math.round((mults.length * ratePence) / 60),
    grossPence: Math.round((sum * ratePence) / 60 / BASE),
  };
}

// Pay for many shifts at once, so weekly overtime can be shared out.
// Overtime is counted per job (never pooled), Monday to Sunday, in time order:
// the minutes past the line are the last ones worked that week.
// shifts: [{ id, jobId, date, start, end, breakMins }], jobsById: Map(jobId -> job).
export function payShifts(shifts, jobsById, bankHolidays) {
  const ordered = [...shifts].sort(
    (a, b) => a.date.localeCompare(b.date) || parseTime(a.start) - parseTime(b.start),
  );
  const usedByJobWeek = new Map();
  const out = new Map();

  for (const s of ordered) {
    const job = jobsById.get(s.jobId);
    let overtimeFrom = Infinity;
    if (job.overtimeAfterMins && job.overtimeMultiplierBp) {
      const key = `${s.jobId}|${weekStart(s.date)}`;
      const used = usedByJobWeek.get(key) ?? 0;
      overtimeFrom = Math.max(0, job.overtimeAfterMins - used);
      const pay = grossPence(s, job, { bankHolidays, overtimeFrom });
      usedByJobWeek.set(key, used + pay.minutes);
      out.set(s.id, { ...pay, overtimeMinutes: Math.max(0, pay.minutes - overtimeFrom) });
      continue;
    }
    out.set(s.id, { ...grossPence(s, job, { bankHolidays }), overtimeMinutes: 0 });
  }
  return out;
}

// [startMs, endMs) for overlap checks.
export function shiftInterval(shift) {
  const { startMs, endMs } = shiftSpan(shift);
  return [startMs, endMs];
}
