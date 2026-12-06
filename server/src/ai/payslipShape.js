import { z } from 'zod';

// What a payslip reader returns: text copied from the payslip, never numbers it worked out.
// Single figures: { value, quote }. Hours and "other deductions" can be several lines, so
// the reader lists each one and code adds them up.
export const SINGLE_FIELDS = [
  'payDate', 'periodStart', 'periodEnd', 'grossPay', 'tax', 'nationalInsurance', 'pension',
  'employerPension', 'netPay', 'ytdGross', 'ytdTax', 'ytdNi',
];
export const LIST_FIELDS = ['hours', 'otherDeductions'];

const text = z.string().trim().max(200).nullable();
const single = z.object({ value: text, quote: text });
const list = z.object({ values: z.array(z.string().trim().max(50)).max(20), quote: text });

export const readingSchema = z.object({
  ...Object.fromEntries(SINGLE_FIELDS.map((k) => [k, single.optional()])),
  ...Object.fromEntries(LIST_FIELDS.map((k) => [k, list.optional()])),
});

// The same shape as JSON Schema, for Gemini's structured output.
const nullableString = { type: ['string', 'null'] };
export const readingJsonSchema = {
  type: 'object',
  properties: {
    ...Object.fromEntries(SINGLE_FIELDS.map((k) => [k, {
      type: 'object',
      properties: { value: nullableString, quote: nullableString },
      required: ['value', 'quote'],
    }])),
    ...Object.fromEntries(LIST_FIELDS.map((k) => [k, {
      type: 'object',
      properties: { values: { type: 'array', items: { type: 'string' } }, quote: nullableString },
      required: ['values', 'quote'],
    }])),
  },
  required: [...SINGLE_FIELDS, ...LIST_FIELDS],
};

export const FIELD_HELP = {
  payDate: 'the date you are paid (pay date / payment date / process date)',
  periodStart: 'first day of the pay period the payslip covers, if printed',
  periodEnd: 'last day of the pay period the payslip covers, if printed',
  grossPay: 'total gross pay for this period (not year to date)',
  tax: 'PAYE income tax deducted this period',
  nationalInsurance: "employee's National Insurance deducted this period",
  pension: "employee's pension contribution deducted this period",
  employerPension: "employer's pension contribution this period (shown for information, not deducted)",
  netPay: 'net pay / take-home pay this period',
  ytdGross: 'gross pay year to date (taxable pay to date)',
  ytdTax: 'tax paid year to date',
  ytdNi: 'employee National Insurance year to date',
  hours: 'hours paid this period: one entry per pay line that shows hours (basic, overtime, holiday ...)',
  otherDeductions: 'any other deductions this period (student loan, union, salary advance ...): one entry each',
};
