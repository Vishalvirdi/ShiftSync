import { payPeriodFor, nextPeriod, paydayFor, addDays } from '../pay/index.js';

// Which pay period a pay date belongs to, from the job's pay cycle and arrears:
// the period whose payday is that date, or failing that the one N periods back.
export function guessPeriod(job, payDate, bankHolidays = new Set()) {
  if (!job || !payDate) return null;
  // Walk forward from a few periods before the pay date.
  let period = payPeriodFor(job, addDays(payDate, -400));
  let fallback = null;
  for (let i = 0; i < 120 && period.start <= payDate; i++) {
    const payday = paydayFor(job, period, bankHolidays);
    if (payday === payDate) return period;
    if (payday <= payDate) fallback = period;
    period = nextPeriod(job, period);
  }
  return fallback;
}
