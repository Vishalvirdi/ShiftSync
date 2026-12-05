import { fromDbDate } from './dates.js';

export const EXTRA_FIELDS = [
  'sundayMultiplierBp', 'bankHolidayMultiplierBp', 'nightMultiplierBp',
  'nightStartMins', 'nightEndMins', 'overtimeAfterMins', 'overtimeMultiplierBp',
];

// A Prisma job (with payRates) in the shape the pay code expects.
export function toPayJob(job) {
  return {
    id: job.id,
    startDate: fromDbDate(job.startDate),
    endDate: fromDbDate(job.endDate),
    rates: job.payRates.map((r) => ({ ratePence: r.ratePence, effectiveFrom: fromDbDate(r.effectiveFrom) })),
    ...Object.fromEntries(EXTRA_FIELDS.map((k) => [k, job[k]])),
  };
}
