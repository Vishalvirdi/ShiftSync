import { shiftsWithPay } from './shiftData.js';
import { todayUK } from './dates.js';
import { monthStart } from '../pay/index.js';

// Worked-so-far totals per job: shifts up to and including today (planned shifts don't count).
// Returns Map(jobId -> { shiftCount, minutes, grossPence, avgRatePence, thisMonthMinutes, firstShift, lastShift }).
export async function jobStats(userId, earliestStart, today = todayUK()) {
  const out = new Map();
  if (!earliestStart || earliestStart > today) return out;
  const { shifts } = await shiftsWithPay(userId, earliestStart, today);
  const thisMonth = monthStart(today);
  for (const s of shifts) {
    if (s.date > today) continue;
    const t = out.get(s.jobId) ?? { shiftCount: 0, minutes: 0, grossPence: 0, thisMonthMinutes: 0, firstShift: s.date, lastShift: s.date };
    t.shiftCount++;
    t.minutes += s.minutes;
    t.grossPence += s.grossPence;
    if (s.date >= thisMonth) t.thisMonthMinutes += s.minutes;
    if (s.date < t.firstShift) t.firstShift = s.date;
    if (s.date > t.lastShift) t.lastShift = s.date;
    out.set(s.jobId, t);
  }
  for (const t of out.values()) t.avgRatePence = t.minutes ? Math.round((t.grossPence * 60) / t.minutes) : null;
  return out;
}

export const EMPTY_STATS = { shiftCount: 0, minutes: 0, grossPence: 0, avgRatePence: null, thisMonthMinutes: 0, firstShift: null, lastShift: null };
