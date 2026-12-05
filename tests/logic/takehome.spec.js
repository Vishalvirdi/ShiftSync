// Take-home estimates, tax years, paydays and the minimum wage check (2026/27 rates).
import { test, expect } from '@playwright/test';
import {
  estimateTakeHome, taxForPeriod, niForPeriod, pensionForPeriod, parseTaxCode,
  taxYearOf, payPeriodFor, paydayFor, ageOn, minimumWageOn, checkMinimumWage,
} from '../../server/src/pay/index.js';

const about = (pence, pounds) => expect(Math.abs(pence - pounds * 100)).toBeLessThanOrEqual(100); // within £1

test.describe('worked example from the build plan', () => {
  // 130 h at £12.71 in a month, tax code 1257L, 5% relief-at-source pension.
  const gross = 130 * 1271;
  const est = estimateTakeHome(gross, { taxCode: '1257L', payFrequency: 'MONTHLY', pensionMethod: 'RELIEF_AT_SOURCE', pensionPercentBp: 500 });

  test('gross is £1,652.30', () => expect(gross).toBe(165230));
  test('tax about £121, NI about £48', () => {
    about(est.taxPence, 121);
    about(est.niPence, 48);
  });
  test('you pay about £45 and HMRC adds about £11', () => {
    about(est.pensionPence, 45);
    about(est.pensionReliefPence, 11);
  });
  test('take-home about £1,438', () => about(est.takeHomePence, 1438));
});

test.describe('income tax', () => {
  test('a BR second job taxes every pound at 20%', () => {
    expect(taxForPeriod(40000, 'BR', 'WEEKLY').taxPence).toBe(8000);
    expect(taxForPeriod(123457, 'BR', 'MONTHLY').taxPence).toBe(24691);
  });
  test('D0 is 40% on everything, NT is no tax', () => {
    expect(taxForPeriod(50000, 'D0', 'WEEKLY').taxPence).toBe(20000);
    expect(taxForPeriod(50000, 'NT', 'WEEKLY').taxPence).toBe(0);
  });
  test('pay under the allowance has no tax', () => {
    expect(taxForPeriod(100000, '1257L', 'MONTHLY').taxPence).toBe(0);
  });
  test('0T: no allowance, normal bands', () => {
    expect(taxForPeriod(100000, '0T', 'MONTHLY').taxPence).toBe(20000);
  });
  test('higher rate above the basic band', () => {
    // £10,000 in a month: £1,048.25 free, £3,141.66 at 20%, the rest at 40%.
    expect(taxForPeriod(1_000_000, '1257L', 'MONTHLY').taxPence).toBe(295236);
  });
  test('emergency W1/M1 suffixes and Welsh C prefix are understood', () => {
    expect(parseTaxCode('1257L M1')).toEqual(parseTaxCode('1257L'));
    expect(parseTaxCode('C1257L')).toEqual(parseTaxCode('1257L'));
  });
  test("codes we can't estimate say so", () => {
    expect(parseTaxCode('K475').error).toMatch(/can't estimate/i);
    expect(parseTaxCode('S1257L').error).toMatch(/Scottish/);
    expect(estimateTakeHome(50000, { taxCode: 'K475', payFrequency: 'WEEKLY' }).error).toBeTruthy();
  });
});

test.describe('National Insurance', () => {
  test('nothing below the primary threshold (£242 a week)', () => expect(niForPeriod(24200, 'WEEKLY')).toBe(0));
  test('8% between the thresholds', () => expect(niForPeriod(34200, 'WEEKLY')).toBe(800));
  test('2% above the upper earnings limit', () => expect(niForPeriod(106700, 'WEEKLY')).toBe(5800 + 200));
  test('NI is per job, never pooled: two £200 weeks pay nothing', () => {
    expect(niForPeriod(20000, 'WEEKLY') + niForPeriod(20000, 'WEEKLY')).toBe(0);
    expect(niForPeriod(40000, 'WEEKLY')).toBeGreaterThan(0); // the same pay from one job would
  });
});

test.describe('pension methods', () => {
  const gross = 165230;
  const job = (pensionMethod) => ({ taxCode: '1257L', payFrequency: 'MONTHLY', pensionMethod, pensionPercentBp: 500 });
  test('only earnings above the lower limit count', () => {
    expect(pensionForPeriod(52000, 'NET_PAY', 500, 'MONTHLY').contributionPence).toBe(0);
  });
  test('net pay: the pension comes off before tax', () => {
    const net = estimateTakeHome(gross, job('NET_PAY'));
    const none = estimateTakeHome(gross, job('NONE'));
    expect(net.taxPence).toBeLessThan(none.taxPence);
    expect(net.niPence).toBe(none.niPence);
  });
  test('salary sacrifice: before tax and NI', () => {
    const ss = estimateTakeHome(gross, job('SALARY_SACRIFICE'));
    const none = estimateTakeHome(gross, job('NONE'));
    expect(ss.niPence).toBeLessThan(none.niPence);
    expect(ss.taxPence).toBeLessThan(none.taxPence);
  });
});

test.describe('tax years and paydays', () => {
  test('the tax year changes on 6 April', () => {
    expect(taxYearOf('2026-04-05').label).toBe('2025/26');
    expect(taxYearOf('2026-04-06')).toEqual({ label: '2026/27', start: '2026-04-06', end: '2027-04-05' });
  });
  const weekly = { payFrequency: 'WEEKLY', paydayRule: 'FRI', arrearsPeriods: 1, startDate: '2025-09-01' };
  test('weekly, paid Friday a week behind', () => {
    const p = payPeriodFor(weekly, '2026-12-02');
    expect(p).toEqual({ start: '2026-11-30', end: '2026-12-06' });
    expect(paydayFor(weekly, p)).toBe('2026-12-11');
  });
  test('fortnightly periods count from the job start week', () => {
    const job = { ...weekly, payFrequency: 'FORTNIGHTLY', arrearsPeriods: 0 };
    expect(payPeriodFor(job, '2025-09-14')).toEqual({ start: '2025-09-01', end: '2025-09-14' });
    expect(payPeriodFor(job, '2025-09-15')).toEqual({ start: '2025-09-15', end: '2025-09-28' });
  });
  test('monthly on the last Friday moves off Christmas Day', () => {
    const job = { payFrequency: 'MONTHLY', paydayRule: 'LAST_FRI', arrearsPeriods: 0, startDate: '2025-09-01' };
    expect(paydayFor(job, payPeriodFor(job, '2026-12-10'), new Set(['2026-12-25']))).toBe('2026-12-24');
  });
  test('monthly a month behind on day 28 moves off a weekend', () => {
    const job = { payFrequency: 'MONTHLY', paydayRule: 'DAY_28', arrearsPeriods: 1, startDate: '2025-09-01' };
    expect(paydayFor(job, payPeriodFor(job, '2026-10-10'))).toBe('2026-11-27'); // 28 Nov 2026 is a Saturday
  });
});

test.describe('minimum wage', () => {
  const user22 = { birthMonth: 6, birthYear: 2004 };
  test('age from birth month and year', () => {
    expect(ageOn(6, 2004, '2026-05-31')).toBe(21);
    expect(ageOn(6, 2004, '2026-06-01')).toBe(22);
  });
  test('rates change on 1 April', () => {
    expect(minimumWageOn(22, '2026-03-31')).toBe(1221);
    expect(minimumWageOn(22, '2026-04-01')).toBe(1271);
    expect(minimumWageOn(19, '2026-04-01')).toBe(1085);
    expect(minimumWageOn(17, '2026-04-01')).toBe(800);
  });
  test('£12.00 for a 22-year-old triggers the warning', () => {
    expect(checkMinimumWage(1200, user22, '2026-12-01')).toEqual({ age: 22, minimumPence: 1271, ratePence: 1200 });
  });
  test('£12.00 is fine for a 19-year-old, and £12.71 for anyone', () => {
    expect(checkMinimumWage(1200, { birthMonth: 1, birthYear: 2007 }, '2026-12-01')).toBeNull();
    expect(checkMinimumWage(1271, user22, '2026-12-01')).toBeNull();
  });
});
