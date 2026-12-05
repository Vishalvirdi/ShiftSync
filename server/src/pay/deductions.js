import {
  BASIC_RATE_BAND, HIGHER_RATE_LIMIT, RATES_BP, NI_BP, NI_THRESHOLDS,
  PENSION_BAND, RELIEF_AT_SOURCE_BP, PERIODS_PER_YEAR,
} from './rates-2026-27.js';

// Take-home ESTIMATES for one pay period of one job. Real payroll is cumulative over the
// tax year and handles cases this doesn't, so the UI always labels these "estimate".

const pct = (pence, bp) => Math.round((pence * bp) / 10_000);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// Tax code -> how to tax this period, or { error } if we can't estimate it.
export function parseTaxCode(raw) {
  const code = String(raw || '').toUpperCase().replace(/\s+/g, '').replace(/(W1|M1|X)$/, '');
  if (code.startsWith('S')) return { error: 'Scottish tax codes aren\'t supported yet' };
  const c = code.replace(/^C/, ''); // Welsh rates match England's
  if (c === 'BR') return { flat: RATES_BP.basic };
  if (c === 'D0') return { flat: RATES_BP.higher };
  if (c === 'D1') return { flat: RATES_BP.additional };
  if (c === 'NT') return { flat: 0 };
  if (c === '0T') return { allowance: 0 };
  const m = /^(\d{1,4})[LMNT]$/.exec(c);
  // HMRC tables: code number x 10 + 9 (1257L -> £12,579 a year).
  if (m) return { allowance: (Number(m[1]) * 10 + 9) * 100 };
  return { error: `Can't estimate tax for code ${raw}` };
}

// Income tax on one period's taxable pay (non-cumulative, like a W1/M1 code).
export function taxForPeriod(taxablePence, taxCode, frequency) {
  const code = parseTaxCode(taxCode);
  if (code.error) return { error: code.error };
  const taxable = Math.max(0, taxablePence);
  if (code.flat !== undefined) return { taxPence: Math.floor((taxable * code.flat) / 10_000) };

  const n = PERIODS_PER_YEAR[frequency];
  const allowance = Math.floor(code.allowance / n);
  // Bands are measured from the top of the allowance.
  const basic = Math.floor(BASIC_RATE_BAND / n);
  const higher = Math.floor(HIGHER_RATE_LIMIT / n);
  const over = Math.max(0, taxable - allowance);
  const inBasic = Math.min(over, basic);
  const inHigher = clamp(over - basic, 0, higher - basic);
  const inAdditional = Math.max(0, over - higher);
  const tax = (inBasic * RATES_BP.basic + inHigher * RATES_BP.higher + inAdditional * RATES_BP.additional) / 10_000;
  return { taxPence: Math.floor(tax) };
}

// Employee NI for one job's period. NI is never pooled across jobs.
export function niForPeriod(grossPence, frequency) {
  const { primary, upper } = NI_THRESHOLDS[frequency];
  const main = clamp(grossPence, primary, upper) - primary;
  const above = Math.max(0, grossPence - upper);
  return pct(main, NI_BP.main) + pct(above, NI_BP.upper);
}

// Your pension contribution on qualifying earnings for one period.
// contributionPence: the full amount going into your pot from you.
// fromPayPence: what actually leaves your pay (relief at source: 80% of it, HMRC adds the rest).
export function pensionForPeriod(grossPence, method, percentBp, frequency) {
  if (!method || method === 'NONE' || !percentBp) return { contributionPence: 0, fromPayPence: 0, reliefPence: 0 };
  const { lower, upper } = PENSION_BAND[frequency];
  const qualifying = clamp(grossPence, lower, upper) - lower;
  const contribution = pct(qualifying, percentBp);
  if (method === 'RELIEF_AT_SOURCE') {
    const relief = pct(contribution, RELIEF_AT_SOURCE_BP);
    return { contributionPence: contribution, fromPayPence: contribution - relief, reliefPence: relief };
  }
  return { contributionPence: contribution, fromPayPence: contribution, reliefPence: 0 };
}

// Gross -> take-home for one pay period of one job.
// job: { taxCode, payFrequency, pensionMethod, pensionPercentBp }
export function estimateTakeHome(grossPence, job) {
  const freq = job.payFrequency;
  const pension = pensionForPeriod(grossPence, job.pensionMethod, job.pensionPercentBp, freq);

  // Net pay arrangement: pension comes off before tax. Salary sacrifice: before tax and NI.
  const sacrifice = job.pensionMethod === 'SALARY_SACRIFICE' ? pension.contributionPence : 0;
  const beforeTax = job.pensionMethod === 'NET_PAY' ? pension.contributionPence : sacrifice;
  const tax = taxForPeriod(grossPence - beforeTax, job.taxCode, freq);
  if (tax.error) return { grossPence, error: tax.error };
  const ni = niForPeriod(grossPence - sacrifice, freq);

  return {
    grossPence,
    taxPence: tax.taxPence,
    niPence: ni,
    pensionPence: pension.fromPayPence,
    pensionReliefPence: pension.reliefPence,
    takeHomePence: grossPence - tax.taxPence - ni - pension.fromPayPence,
  };
}
