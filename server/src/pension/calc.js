import { daysBetween } from '../pay/time.js';
import { addMonths, monthEnd, monthStart } from '../pay/periods.js';

export const REMINDER_DAYS = 30;
export const NEST_URL = 'https://www.nestpensions.org.uk';

// What one confirmed payslip paid into the pension (pence).
// Relief at source: the payslip shows 80% of your contribution; the provider claims the other
// 20% basic-rate relief from HMRC, so relief = your payment / 4. Net pay and salary sacrifice
// get their relief through lower tax, so nothing is added.
export function contributionFromPayslip(payslip, pensionMethod) {
  const employeePence = payslip.pensionPence ?? 0;
  const employerPence = payslip.employerPensionPence ?? 0;
  if (employeePence <= 0 && employerPence <= 0) return null;
  const reliefPence = pensionMethod === 'RELIEF_AT_SOURCE' ? Math.round(Math.max(employeePence, 0) / 4) : 0;
  return { employeePence, employerPence, reliefPence };
}

export function totalsOf(contributions) {
  const t = { employeePence: 0, employerPence: 0, reliefPence: 0 };
  for (const c of contributions) {
    t.employeePence += c.employeePence;
    t.employerPence += c.employerPence;
    t.reliefPence += c.reliefPence;
  }
  return { ...t, totalPence: t.employeePence + t.employerPence + t.reliefPence };
}

// Month by month from the first contribution or pot value to this month: running totals paid in
// (yours, employer, relief) and the latest pot value known by the end of that month.
// contributions: [{ date, employeePence, employerPence, reliefPence }], pots: [{ date, valuePence }].
export function pensionSeries(contributions, pots, today) {
  const dates = [...contributions.map((c) => c.date), ...pots.map((p) => p.date)].sort();
  if (!dates.length) return [];
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const cs = [...contributions].sort(byDate);
  const ps = [...pots].sort(byDate);
  const last = monthStart(today > dates.at(-1) ? today : dates.at(-1));
  const out = [];
  const run = { employeePence: 0, employerPence: 0, reliefPence: 0 };
  let ci = 0;
  let pi = 0;
  let pot = null;
  for (let m = monthStart(dates[0]); m <= last && out.length < 600; m = addMonths(m, 1)) {
    const end = monthEnd(m);
    while (ci < cs.length && cs[ci].date <= end) {
      run.employeePence += cs[ci].employeePence;
      run.employerPence += cs[ci].employerPence;
      run.reliefPence += cs[ci].reliefPence;
      ci++;
    }
    while (pi < ps.length && ps[pi].date <= end) pot = ps[pi++].valuePence;
    out.push({ month: m, ...run, paidInPence: run.employeePence + run.employerPence + run.reliefPence, potPence: pot });
  }
  return out;
}

// Time to copy the pot value across again? No value yet, or the last one is 30+ days old.
export function reminderDue(latestPot, today) {
  return !latestPot || daysBetween(latestPot.date, today) >= REMINDER_DAYS;
}
