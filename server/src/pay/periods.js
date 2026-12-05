import { addDays, weekday, daysBetween } from './time.js';
import { PERIODS_PER_YEAR } from './rates-2026-27.js';

// ---------- tax years: 6 April to 5 April ----------
export function taxYearOf(date) {
  const y = Number(date.slice(0, 4));
  const startYear = date >= `${y}-04-06` ? y : y - 1;
  return {
    label: `${startYear}/${String(startYear + 1).slice(2)}`,
    start: `${startYear}-04-06`,
    end: `${startYear + 1}-04-05`,
  };
}

// ---------- calendar helpers ----------
export const monthStart = (date) => `${date.slice(0, 7)}-01`;
export function monthEnd(date) {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${date.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}
export function addMonths(date, n) {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + n;
  const ny = y + Math.floor(m / 12);
  const nm = ((m % 12) + 12) % 12;
  return `${ny}-${String(nm + 1).padStart(2, '0')}-01`;
}
// Week containing date, starting on startDay (0 = Sunday, 1 = Monday ...).
export const weekStartOn = (date, startDay = 1) => addDays(date, -((weekday(date) - startDay + 7) % 7));

const DAY_INDEX = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const LENGTH_DAYS = { WEEKLY: 7, FORTNIGHTLY: 14, FOUR_WEEKLY: 28 };

// ---------- pay periods ----------
// Weekly pay runs Monday to Sunday. Fortnightly and four-weekly periods count from the
// Monday of the job's start week. Monthly pay is by calendar month.
export function payPeriodFor(job, date) {
  if (job.payFrequency === 'MONTHLY') return { start: monthStart(date), end: monthEnd(date) };
  const len = LENGTH_DAYS[job.payFrequency];
  const anchor = weekStartOn(job.startDate, 1);
  const k = Math.floor(daysBetween(anchor, date) / len);
  const start = addDays(anchor, k * len);
  return { start, end: addDays(start, len - 1) };
}

export function nextPeriod(job, period) {
  return payPeriodFor(job, addDays(period.end, 1));
}

// ---------- paydays ----------
const isWorkingDay = (d, bankHolidays) => weekday(d) !== 0 && weekday(d) !== 6 && !bankHolidays.has(d);

// Payday for a period, before arrears: the payday weekday in the period's last week
// (weekly-type), or the payday in the period's month (monthly). A payday on a weekend or
// bank holiday moves to the working day before. Arrears push it N periods later.
export function paydayFor(job, period, bankHolidays = new Set()) {
  const arrears = job.arrearsPeriods ?? 0;
  let day;
  if (job.payFrequency === 'MONTHLY') {
    const month = addMonths(period.start, arrears);
    const end = monthEnd(month);
    const rule = job.paydayRule || 'LAST_DAY';
    if (rule === 'LAST_DAY') day = end;
    else if (rule.startsWith('DAY_')) day = `${month.slice(0, 7)}-${String(Number(rule.slice(4))).padStart(2, '0')}`;
    else day = addDays(end, -((weekday(end) - DAY_INDEX[rule.slice(5)] + 7) % 7)); // LAST_FRI etc.
  } else {
    const end = addDays(period.end, arrears * LENGTH_DAYS[job.payFrequency]);
    const target = DAY_INDEX[job.paydayRule || 'FRI'];
    day = addDays(end, -((weekday(end) - target + 7) % 7)); // last payday weekday on or before the end
  }
  while (!isWorkingDay(day, bankHolidays)) day = addDays(day, -1);
  return day;
}

export const periodsPerYear = (frequency) => PERIODS_PER_YEAR[frequency];
