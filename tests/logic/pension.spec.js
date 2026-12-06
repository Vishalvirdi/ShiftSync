import { test, expect } from '@playwright/test';
import { contributionFromPayslip, totalsOf, pensionSeries, reminderDue } from '../../server/src/pension/calc.js';

test.describe('pension contributions from a payslip', () => {
  const slip = { pensionPence: 1144, employerPensionPence: 686 };
  test('relief at source: the provider adds 25% of what you paid (20% basic-rate relief)', () => {
    expect(contributionFromPayslip(slip, 'RELIEF_AT_SOURCE')).toEqual({ employeePence: 1144, employerPence: 686, reliefPence: 286 });
  });
  test('the worked example: £45 of yours gets about £11 relief', () => {
    expect(contributionFromPayslip({ pensionPence: 4500, employerPensionPence: 3400 }, 'RELIEF_AT_SOURCE').reliefPence).toBe(1125);
  });
  test('net pay and salary sacrifice: relief comes through lower tax, nothing added', () => {
    expect(contributionFromPayslip(slip, 'NET_PAY').reliefPence).toBe(0);
    expect(contributionFromPayslip(slip, 'SALARY_SACRIFICE').reliefPence).toBe(0);
  });
  test('employer only still counts', () => {
    expect(contributionFromPayslip({ pensionPence: null, employerPensionPence: 500 }, 'NET_PAY')).toEqual({ employeePence: 0, employerPence: 500, reliefPence: 0 });
  });
  test('no pension on the payslip: no contribution', () => {
    expect(contributionFromPayslip({ pensionPence: 0, employerPensionPence: null }, 'RELIEF_AT_SOURCE')).toBeNull();
  });
});

test('totals', () => {
  const c = { employeePence: 1144, employerPence: 686, reliefPence: 286 };
  expect(totalsOf([c, c, c])).toEqual({ employeePence: 3432, employerPence: 2058, reliefPence: 858, totalPence: 6348 });
  expect(totalsOf([])).toEqual({ employeePence: 0, employerPence: 0, reliefPence: 0, totalPence: 0 });
});

test.describe('chart series', () => {
  const c = (date, e = 1000) => ({ date, employeePence: e, employerPence: 600, reliefPence: 250 });
  test('running totals month by month, with gaps filled', () => {
    const s = pensionSeries([c('2026-09-25'), c('2026-11-27')], [], '2026-12-06');
    expect(s.map((m) => [m.month, m.paidInPence, m.potPence])).toEqual([
      ['2026-09-01', 1850, null],
      ['2026-10-01', 1850, null],
      ['2026-11-01', 3700, null],
      ['2026-12-01', 3700, null],
    ]);
  });
  test('the pot value carries forward until a new one', () => {
    const s = pensionSeries([c('2026-10-30')], [{ date: '2026-10-31', valuePence: 2000 }, { date: '2026-12-01', valuePence: 4100 }], '2026-12-06');
    expect(s.map((m) => [m.month, m.potPence])).toEqual([
      ['2026-10-01', 2000],
      ['2026-11-01', 2000],
      ['2026-12-01', 4100],
    ]);
  });
  test('input order does not matter; no data, no series', () => {
    const a = pensionSeries([c('2026-11-27'), c('2026-09-25')], [], '2026-12-06');
    expect(a.at(-1).paidInPence).toBe(3700);
    expect(pensionSeries([], [], '2026-12-06')).toEqual([]);
  });
});

test('monthly reminder', () => {
  expect(reminderDue(null, '2026-12-06')).toBe(true);
  expect(reminderDue({ date: '2026-11-07' }, '2026-12-06')).toBe(false); // 29 days
  expect(reminderDue({ date: '2026-11-06' }, '2026-12-06')).toBe(true); // 30 days
});
