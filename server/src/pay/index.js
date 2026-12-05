// All pay maths. Plain functions, whole minutes and whole pence; no AI, no floats in money.
export { ShiftError, parseTime, formatTime, addDays, daysBetween, weekStart, weekday, todayUK, londonInstant } from './time.js';
export { shiftSpan, shiftMinutes, isNightShift } from './shift.js';
export { rateOn } from './rates.js';
export { extrasFor, grossPence, payShifts, shiftInterval } from './gross.js';
export { bankHolidays, startBankHolidayRefresh } from './bankHolidays.js';
export { parseTaxCode, taxForPeriod, niForPeriod, pensionForPeriod, estimateTakeHome } from './deductions.js';
export {
  taxYearOf, monthStart, monthEnd, addMonths, weekStartOn, payPeriodFor, nextPeriod, paydayFor, periodsPerYear,
} from './periods.js';
export { ageOn, minimumWageOn, checkMinimumWage } from './minimumWage.js';
export * as RATES from './rates-2026-27.js';
