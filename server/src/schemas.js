import { z } from 'zod';

const thisYear = new Date().getUTCFullYear();

// "YYYY-MM-DD", between 2000 and 2100.
export const isoDate = z.iso
  .date({ error: 'Use a date like 2026-12-04' })
  .refine((d) => d >= '2000-01-01' && d <= '2100-12-31', 'Date is out of range');

// Money is whole pence. 1271 = £12.71. Max £1,000/h.
export const ratePence = z.int({ error: 'Rate must be whole pence' }).min(1).max(100_000);

// ---------- auth ----------
export const registerSchema = z.object({
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
  birthMonth: z.int().min(1).max(12),
  birthYear: z.int().min(1900).max(thisYear - 13),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().max(200),
});

// ---------- jobs ----------
const WEEKDAYS = 'MON|TUE|WED|THU|FRI|SAT|SUN';
const WEEKLY_PAYDAY = new RegExp(`^(${WEEKDAYS})$`);
const MONTHLY_PAYDAY = new RegExp(`^(DAY_([1-9]|1\d|2[0-8])|LAST_DAY|LAST_(${WEEKDAYS}))$`);

// Field rules without defaults (used as-is for PATCH).
const jobShape = {
  employer: z.string().trim().min(1, 'Required').max(80),
  title: z.string().trim().min(1, 'Required').max(80),
  startDate: isoDate,
  endDate: isoDate.nullable(),
  payFrequency: z.enum(['WEEKLY', 'FORTNIGHTLY', 'FOUR_WEEKLY', 'MONTHLY']),
  paydayRule: z.string().trim().toUpperCase().nullable(),
  arrearsPeriods: z.int().min(0).max(6),
  taxCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9A-Z]{2,7}( ?(W1|M1|X))?$/, 'Tax code looks wrong (e.g. 1257L, BR, D0)'),
  pensionMethod: z.enum(['NONE', 'RELIEF_AT_SOURCE', 'NET_PAY', 'SALARY_SACRIFICE']),
  // Basis points: 500 = 5%.
  pensionPercentBp: z.int().min(0).max(10_000),
};

// Same rules plus defaults, for creating a job.
const jobShapeWithDefaults = {
  ...jobShape,
  endDate: jobShape.endDate.default(null),
  paydayRule: jobShape.paydayRule.default(null),
  arrearsPeriods: jobShape.arrearsPeriods.default(0),
  taxCode: jobShape.taxCode.default('1257L'),
  pensionMethod: jobShape.pensionMethod.default('NONE'),
  pensionPercentBp: jobShape.pensionPercentBp.default(0),
};

function checkJob(job, ctx) {
  if (job.endDate && job.endDate < job.startDate) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date is before the start date' });
  }
  if (job.paydayRule) {
    const re = job.payFrequency === 'MONTHLY' ? MONTHLY_PAYDAY : WEEKLY_PAYDAY;
    if (!re.test(job.paydayRule)) {
      ctx.addIssue({ code: 'custom', path: ['paydayRule'], message: 'Payday rule does not fit the pay frequency' });
    }
  }
  if (job.pensionMethod === 'NONE' && job.pensionPercentBp > 0) {
    ctx.addIssue({ code: 'custom', path: ['pensionPercentBp'], message: 'Pick a pension method first' });
  }
}

// A whole job (e.g. stored job merged with a PATCH).
export const jobSchema = z.object(jobShape).superRefine(checkJob);

export const createJobSchema = z
  .object({ ...jobShapeWithDefaults, initialRatePence: ratePence })
  .strict()
  .superRefine(checkJob);

// PATCH: any subset of fields, no defaults; the merged job is checked with jobSchema.
export const updateJobSchema = z.object(jobShape).partial().strict();

export const addRateSchema = z.object({ ratePence, effectiveFrom: isoDate }).strict();
