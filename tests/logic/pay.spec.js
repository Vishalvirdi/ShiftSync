// Pay maths, tested directly (no server or browser). Money in pence, time in minutes.
import { test, expect } from '@playwright/test';
import {
  shiftMinutes, rateOn, extrasFor, grossPence, payShifts, parseTime, formatTime, weekStart, isNightShift, ShiftError,
} from '../../server/src/pay/index.js';

const shift = (date, start, end, breakMins = 0, extra = {}) => ({ id: `${date}-${start}`, jobId: 'j1', date, start, end, breakMins, ...extra });
const job = (ratePence = 1271, extra = {}) => ({ rates: [{ ratePence, effectiveFrom: '2025-01-01' }], ...extra });
const BH = new Set(['2026-12-25', '2026-12-28', '2026-08-31']);

test.describe('shift length (shiftMinutes)', () => {
  test('day shift minus break', () => {
    expect(shiftMinutes(shift('2026-12-01', '10:00', '17:30', 30))).toBe(420);
  });
  test('no break', () => {
    expect(shiftMinutes(shift('2026-12-01', '09:00', '15:00'))).toBe(360);
  });
  test('night shift crossing midnight', () => {
    expect(shiftMinutes(shift('2026-12-05', '22:00', '06:00'))).toBe(480);
  });
  test('night shift with a break', () => {
    expect(shiftMinutes(shift('2026-12-05', '22:00', '06:00', 30))).toBe(450);
  });
  test('ending exactly at midnight', () => {
    expect(shiftMinutes(shift('2026-12-05', '18:00', '00:00'))).toBe(360);
  });
  test('clocks go forward (29 Mar 2026): 22:00–06:00 is 7 h', () => {
    expect(shiftMinutes(shift('2026-03-28', '22:00', '06:00'))).toBe(420);
  });
  test('clocks go back (25 Oct 2026): 22:00–06:00 is 9 h', () => {
    expect(shiftMinutes(shift('2026-10-24', '22:00', '06:00'))).toBe(540);
  });
  test('a day shift on a clock-change day is unaffected', () => {
    expect(shiftMinutes(shift('2026-03-29', '09:00', '17:00'))).toBe(480);
    expect(shiftMinutes(shift('2026-10-25', '09:00', '17:00'))).toBe(480);
  });
  test('a 0-minute shift is rejected', () => {
    expect(() => shiftMinutes(shift('2026-12-01', '09:00', '09:00'))).toThrow(ShiftError);
  });
  test('a break as long as the shift is rejected', () => {
    expect(() => shiftMinutes(shift('2026-12-01', '09:00', '10:00', 60))).toThrow(/break/i);
  });
  test('a break longer than the shift is rejected', () => {
    expect(() => shiftMinutes(shift('2026-12-01', '09:00', '10:00', 90))).toThrow(/break/i);
  });
  test('isNightShift', () => {
    expect(isNightShift(shift('2026-12-01', '22:00', '06:00'))).toBe(true);
    expect(isNightShift(shift('2026-12-01', '06:00', '14:00'))).toBe(false);
  });
});

test.describe('times', () => {
  test('parse and format HH:mm', () => {
    expect(parseTime('00:00')).toBe(0);
    expect(parseTime('23:59')).toBe(1439);
    expect(formatTime(1320)).toBe('22:00');
    for (const bad of ['24:00', '7:30', '12:60', '', 'noon']) expect(() => parseTime(bad)).toThrow(ShiftError);
  });
  test('weeks start on Monday', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // Sunday -> previous Monday
    expect(weekStart('2026-11-30')).toBe('2026-11-30');
    expect(weekStart('2026-12-03')).toBe('2026-11-30');
  });
});

test.describe('pay rate history (rateOn)', () => {
  const rates = [
    { ratePence: 1221, effectiveFrom: '2025-09-01' },
    { ratePence: 1271, effectiveFrom: '2026-04-01' },
  ];
  test('before the rise uses the old rate', () => expect(rateOn(rates, '2026-03-31')).toBe(1221));
  test('on the day of the rise uses the new rate', () => expect(rateOn(rates, '2026-04-01')).toBe(1271));
  test('after the rise uses the new rate', () => expect(rateOn(rates, '2026-12-01')).toBe(1271));
  test('before the job started there is no rate', () => expect(rateOn(rates, '2025-08-31')).toBeNull());
  test('order of the rate list does not matter', () => expect(rateOn([...rates].reverse(), '2026-05-01')).toBe(1271));

  test('a pay rise in the middle of a week: each shift keeps its own rate', () => {
    const j = { rates: [{ ratePence: 1221, effectiveFrom: '2025-09-01' }, { ratePence: 1271, effectiveFrom: '2026-04-01' }] };
    const pay = payShifts(
      [shift('2026-03-30', '09:00', '17:00'), shift('2026-04-02', '09:00', '17:00')], // Mon, Thu
      new Map([['j1', j]]),
    );
    expect(pay.get('2026-03-30-09:00')).toMatchObject({ ratePence: 1221, grossPence: 9768 });
    expect(pay.get('2026-04-02-09:00')).toMatchObject({ ratePence: 1271, grossPence: 10168 });
  });
});

test.describe('gross pay per shift', () => {
  test('7 h at £12.71 is £88.97', () => {
    expect(grossPence(shift('2026-12-01', '10:00', '17:30', 30), job()).grossPence).toBe(8897);
  });
  test('7.5 h at £12.85 is £96.38 (half a penny rounds up)', () => {
    expect(grossPence(shift('2026-12-05', '22:00', '06:00', 30), job(1285)).grossPence).toBe(9638);
  });
  test('a shift before the job has a rate is an error', () => {
    expect(() => grossPence(shift('2024-12-01', '09:00', '17:00'), job())).toThrow(/no pay rate/);
  });
});

test.describe('extras', () => {
  test('Sunday at time and a half', () => {
    // Sun 6 Dec 2026, 8 h at £10.00 x 1.5 = £120.00
    const pay = grossPence(shift('2026-12-06', '09:00', '17:00'), job(1000, { sundayMultiplierBp: 15000 }));
    expect(pay).toMatchObject({ basePence: 8000, grossPence: 12000 });
  });
  test('Saturday night into Sunday: only the Sunday hours get the extra', () => {
    // Sat 5 Dec 22:00 -> Sun 06:00: 2 h Saturday at 1x, 6 h Sunday at 2x, at £10 = £20 + £120
    const pay = grossPence(shift('2026-12-05', '22:00', '06:00'), job(1000, { sundayMultiplierBp: 20000 }));
    expect(pay.grossPence).toBe(14000);
  });
  test('bank holiday at double time', () => {
    const pay = grossPence(shift('2026-12-25', '10:00', '14:00'), job(1000, { bankHolidayMultiplierBp: 20000 }), { bankHolidays: BH });
    expect(pay.grossPence).toBe(8000);
  });
  test('bank holiday extras need the bank holiday list', () => {
    const pay = grossPence(shift('2026-12-25', '10:00', '14:00'), job(1000, { bankHolidayMultiplierBp: 20000 }));
    expect(pay.grossPence).toBe(4000);
  });
  test('Sunday that is also a bank holiday: the higher extra wins, they do not stack', () => {
    const j = job(1000, { sundayMultiplierBp: 15000, bankHolidayMultiplierBp: 20000 });
    const pay = grossPence(shift('2026-12-27', '10:00', '12:00'), j, { bankHolidays: new Set(['2026-12-27']) });
    expect(pay.grossPence).toBe(4000); // 2 h x £10 x 2, not x 3.5
  });
  test('night pay only inside the night window', () => {
    // 20:00–02:00 with night 22:00–06:00 at 1.25x: 2 h normal + 4 h x 1.25 at £10 = £20 + £50
    const j = job(1000, { nightMultiplierBp: 12500, nightStartMins: 1320, nightEndMins: 360 });
    expect(grossPence(shift('2026-12-01', '20:00', '02:00'), j).grossPence).toBe(7000);
    expect(extrasFor(shift('2026-12-01', '20:00', '02:00'), j).filter((m) => m === 12500)).toHaveLength(240);
  });
  test('the unpaid break comes out of the middle of the shift', () => {
    // Sat 20:00 -> Sun 04:00 with a 60 min break, Sunday at 2x.
    // 7 paid hours; break is 23:30–00:30, so 3.5 h Sat + 3.5 h Sun at £10 = £35 + £70.
    const pay = grossPence(shift('2026-12-05', '20:00', '04:00', 60), job(1000, { sundayMultiplierBp: 20000 }));
    expect(pay).toMatchObject({ minutes: 420, grossPence: 10500 });
  });
  test('no extras set: gross equals base', () => {
    const pay = grossPence(shift('2026-12-06', '09:00', '17:00'), job(1000), { bankHolidays: BH });
    expect(pay.grossPence).toBe(pay.basePence);
  });
});

test.describe('weekly overtime', () => {
  const ot = { overtimeAfterMins: 40 * 60, overtimeMultiplierBp: 15000 };
  const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => shift(d, '08:00', '17:00')); // 5 x 9 h

  test('hours past 40 a week are paid at time and a half', () => {
    const pay = payShifts(week, new Map([['j1', job(1000, ot)]]));
    const all = [...pay.values()];
    expect(all.reduce((t, p) => t + p.overtimeMinutes, 0)).toBe(300);
    // Friday: 36 h already worked, so 4 h at 1x + 5 h at 1.5x = £40 + £75.
    expect(pay.get('2026-12-04-08:00')).toMatchObject({ overtimeMinutes: 300, grossPence: 11500 });
    expect(pay.get('2026-11-30-08:00').grossPence).toBe(9000);
  });
  test('overtime counts per job, never pooled across jobs', () => {
    const mixed = week.map((s, i) => ({ ...s, jobId: i < 3 ? 'j1' : 'j2' }));
    const pay = payShifts(mixed, new Map([['j1', job(1000, ot)], ['j2', job(1000, ot)]]));
    expect([...pay.values()].every((p) => p.overtimeMinutes === 0)).toBe(true);
  });
  test('a new week starts counting again on Monday', () => {
    const twoWeeks = [...week, shift('2026-12-07', '08:00', '17:00')];
    const pay = payShifts(twoWeeks, new Map([['j1', job(1000, ot)]]));
    expect(pay.get('2026-12-07-08:00').overtimeMinutes).toBe(0);
  });
  test('shift order in the input does not change the result', () => {
    const pay = payShifts([...week].reverse(), new Map([['j1', job(1000, ot)]]));
    expect(pay.get('2026-12-04-08:00').overtimeMinutes).toBe(300);
  });
});
