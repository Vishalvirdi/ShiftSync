import { z } from 'zod';

const thisYear = new Date().getUTCFullYear();

// "YYYY-MM-DD", between 2000 and 2100.
export const isoDate = z.iso
  .date({ error: 'Use a date like 2026-12-04' })
  .refine((d) => d >= '2000-01-01' && d <= '2100-12-31', 'Date is out of range');

// Money is whole pence. 1271 = £12.71. Max £1,000/h.
export const ratePence = z.int({ error: 'Rate must be whole pence' }).min(1).max(100_000);

// Pay multipliers in basis points: 10000 = normal pay, 15000 = time and a half, up to triple.
const multiplierBp = z.int().min(10_000, 'At least 1×').max(30_000, 'At most 3×');
const minuteOfDay = z.int().min(0).max(1439);

// "HH:mm", 00:00–23:59.
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30');

// ---------- auth ----------
export const registerSchema = z.object({
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
  birthMonth: z.int().min(1).max(12),
  birthYear: z.int().min(1900).max(thisYear - 13),
});

export const settingsSchema = z.object({ weekStartDay: z.int().min(0).max(6) }).strict();

export const verifyEmailSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Type the 6-digit code from the email') }).strict();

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
  // Optional extras (null = not used).
  sundayMultiplierBp: multiplierBp.nullable(),
  bankHolidayMultiplierBp: multiplierBp.nullable(),
  nightMultiplierBp: multiplierBp.nullable(),
  nightStartMins: minuteOfDay.nullable(),
  nightEndMins: minuteOfDay.nullable(),
  overtimeAfterMins: z.int().min(60).max(7 * 24 * 60).nullable(),
  overtimeMultiplierBp: multiplierBp.nullable(),
};

const EXTRA_KEYS = [
  'sundayMultiplierBp', 'bankHolidayMultiplierBp', 'nightMultiplierBp',
  'nightStartMins', 'nightEndMins', 'overtimeAfterMins', 'overtimeMultiplierBp',
];

// Same rules plus defaults, for creating a job.
const jobShapeWithDefaults = {
  ...jobShape,
  endDate: jobShape.endDate.default(null),
  paydayRule: jobShape.paydayRule.default(null),
  arrearsPeriods: jobShape.arrearsPeriods.default(0),
  taxCode: jobShape.taxCode.default('1257L'),
  pensionMethod: jobShape.pensionMethod.default('NONE'),
  pensionPercentBp: jobShape.pensionPercentBp.default(0),
  ...Object.fromEntries(EXTRA_KEYS.map((k) => [k, jobShape[k].default(null)])),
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
  const nightTimes = job.nightStartMins != null || job.nightEndMins != null;
  if (job.nightMultiplierBp && (job.nightStartMins == null || job.nightEndMins == null)) {
    ctx.addIssue({ code: 'custom', path: ['nightStartMins'], message: 'Night pay needs a start and end time' });
  }
  if (nightTimes && !job.nightMultiplierBp) {
    ctx.addIssue({ code: 'custom', path: ['nightMultiplierBp'], message: 'Set the night pay multiplier' });
  }
  if (job.nightStartMins != null && job.nightStartMins === job.nightEndMins) {
    ctx.addIssue({ code: 'custom', path: ['nightEndMins'], message: 'Night hours start and end at the same time' });
  }
  if (!!job.overtimeAfterMins !== !!job.overtimeMultiplierBp) {
    ctx.addIssue({ code: 'custom', path: ['overtimeMultiplierBp'], message: 'Overtime needs both the hours and the multiplier' });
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

// ---------- shifts ----------
const shiftShape = {
  jobId: z.string().min(1).max(40),
  date: isoDate,
  start: hhmm,
  end: hhmm,
  breakMins: z.int({ error: 'Break must be whole minutes' }).min(0).max(600).default(0),
  notes: z.string().trim().max(500).nullable().default(null),
};

// Shift mode saves the real start and end with source SHIFT_MODE.
export const createShiftSchema = z.object({ ...shiftShape, source: z.enum(['MANUAL', 'SHIFT_MODE']).default('MANUAL') }).strict();
export const updateShiftSchema = z
  .object({ ...shiftShape, breakMins: shiftShape.breakMins.unwrap(), notes: shiftShape.notes.unwrap() })
  .partial()
  .strict();
// Live estimate while filling in the form; ignoreId = the shift being edited.
export const previewShiftSchema = z
  .object({ ...shiftShape, notes: z.any().optional(), ignoreId: z.string().max(40).optional() })
  .strict();

export const rangeSchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((r) => r.from <= r.to, { message: '"from" is after "to"', path: ['to'] });

export const copyWeekSchema = z.object({ from: isoDate, to: isoDate }).strict();

// ---------- payslips ----------
const pence = z.int({ error: 'Use whole pence' }).min(0).max(100_000_000).nullable();
export const PAYSLIP_FIGURES = [
  'paidMinutes', 'grossPence', 'taxPence', 'niPence', 'pensionPence', 'employerPensionPence',
  'otherDeductionsPence', 'netPence', 'ytdGrossPence', 'ytdTaxPence', 'ytdNiPence',
];
export const PAYSLIP_DATES = ['payDate', 'periodStart', 'periodEnd'];

export const updatePayslipSchema = z
  .object({
    jobId: z.string().min(1).max(40),
    ...Object.fromEntries(PAYSLIP_DATES.map((k) => [k, isoDate.nullable()])),
    ...Object.fromEntries(PAYSLIP_FIGURES.map((k) => [k, k === 'paidMinutes' ? z.int().min(0).max(744 * 60).nullable() : pence])),
  })
  .partial()
  .strict();

export const payslipListSchema = z.object({
  jobId: z.string().max(40).optional(),
  taxYear: z.string().regex(/^\d{4}$/, 'Use the starting year, e.g. 2026').optional(),
});

// ---------- pension ----------
export const pensionSchemeSchema = z
  .object({
    provider: z.string().trim().min(1, 'Required').max(60),
    websiteUrl: z.url({ protocol: /^https$/, error: 'Use a https:// link' }).max(300).nullable().default(null),
    employerPercentBp: z.int().min(0).max(10_000).default(300),
  })
  .strict();

export const potValueSchema = z
  .object({
    date: isoDate,
    valuePence: z.int({ error: 'Use whole pence' }).min(0).max(1_000_000_000),
  })
  .strict();

// ---------- shift tasks ----------
const taskShape = {
  label: z.string().trim().min(1, 'Required').max(80),
  atMins: z.int().min(0).max(1439).nullable(),
  afterMins: z.int().min(0).max(24 * 60).nullable(),
  repeatMins: z.int().min(5, 'At least every 5 minutes').max(24 * 60).nullable(),
  enabled: z.boolean(),
};
const oneWhen = (t, ctx) => {
  if ((t.atMins == null) === (t.afterMins == null)) {
    ctx.addIssue({ code: 'custom', path: ['atMins'], message: 'Pick a time, or minutes after the shift starts' });
  }
};
export const taskSchema = z.object(taskShape).superRefine(oneWhen);
export const createTaskSchema = z
  .object({
    jobId: z.string().min(1).max(40),
    ...taskShape,
    atMins: taskShape.atMins.default(null),
    afterMins: taskShape.afterMins.default(null),
    repeatMins: taskShape.repeatMins.default(null),
    enabled: taskShape.enabled.default(true),
  })
  .strict()
  .superRefine(oneWhen);
export const updateTaskSchema = z.object(taskShape).partial().strict();

// ---------- HMRC ----------
export const hmrcImportSchema = z
  .object({
    taxYear: z.int().min(2016).max(2100), // starting year: 2025 = 2025-26
    utr: z.string().trim().regex(/^\d{10}$/, 'Your UTR is 10 digits').optional(),
  })
  .strict();
export const hmrcLinkSchema = z.object({ jobId: z.string().min(1).max(40).nullable() }).strict();

// ---------- account ----------
export const deleteAccountSchema = z.object({ password: z.string().min(1, 'Type your password').max(200) }).strict();
