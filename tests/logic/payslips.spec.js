// Payslip helpers, tested directly: blanking, parsing, checks, encryption, file types.
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { redact, NI_MASK, REF_MASK } from '../../server/src/payslips/redact.js';
import { parseMoney, parseHours, parseDate } from '../../server/src/payslips/parse.js';
import { checkAddsUp, compareWithShifts } from '../../server/src/payslips/check.js';
import { sniffFileType } from '../../server/src/payslips/fileType.js';
import { guessPeriod } from '../../server/src/payslips/period.js';
import { encryptFile, decryptFile } from '../../server/src/lib/fileCrypto.js';
import { fakeReadPayslip } from '../../server/src/ai/fakeReader.js';
import { readingSchema } from '../../server/src/ai/payslipShape.js';
import { toFigures } from '../../server/src/payslips/read.js';

test.describe('blanking out NI numbers and employer references', () => {
  test('NI numbers in any spacing', () => {
    expect(redact('NI No: QQ123456C')).toBe(`NI No: ${NI_MASK}`);
    expect(redact('NI number QQ 12 34 56 C.')).toBe(`NI number ${NI_MASK}.`);
    expect(redact('ab 12 34 56 d')).toBe(NI_MASK);
  });
  test('employer PAYE and Accounts Office references', () => {
    expect(redact('Employer ref: 123/AB45678')).toBe(`Employer ref: ${REF_MASK}`);
    expect(redact('PAYE ref 961 / X12')).toBe(`PAYE ref ${REF_MASK}`);
    expect(redact('Accounts Office ref 123PA00012345')).toBe(`Accounts Office ref ${REF_MASK}`);
  });
  test('leaves pay figures and dates alone', () => {
    const text = 'Pay date: 13/11/2026  Gross pay: £381.30  Tax code 1257L  Hours 30.00';
    expect(redact(text)).toBe(text);
  });
});

test.describe('reading figures as printed', () => {
  test('money to pence', () => {
    expect(parseMoney('£381.30')).toBe(38130);
    expect(parseMoney('1,234.5')).toBe(123450);
    expect(parseMoney('£5,212.40')).toBe(521240);
    expect(parseMoney('0.00')).toBe(0);
    expect(parseMoney('12')).toBe(1200);
    expect(parseMoney('-£5.00')).toBe(-500);
    expect(parseMoney('(5.00)')).toBe(-500);
    for (const bad of [null, '', 'abc', '1.234', '£12.3.4', '12,34.00']) expect(parseMoney(bad)).toBeNull();
  });
  test('hours to minutes', () => {
    expect(parseHours('30.00')).toBe(1800);
    expect(parseHours('37.5 hrs')).toBe(2250);
    expect(parseHours('7.25')).toBe(435);
    expect(parseHours('30:15')).toBe(1815);
    expect(parseHours('30h 15m')).toBe(1815);
    for (const bad of [null, '', 'lots', '30:75']) expect(parseHours(bad)).toBeNull();
  });
  test('UK dates', () => {
    expect(parseDate('13/11/2026')).toBe('2026-11-13');
    expect(parseDate('3/4/26')).toBe('2026-04-03');
    expect(parseDate('13.11.2026')).toBe('2026-11-13');
    expect(parseDate('13 Nov 2026')).toBe('2026-11-13');
    expect(parseDate('Friday, 13th November 2026')).toBe('2026-11-13');
    expect(parseDate('2026-11-13')).toBe('2026-11-13');
    for (const bad of ['31/02/2026', '13/13/2026', 'soon', null]) expect(parseDate(bad)).toBeNull();
  });
  test('several hours and deduction lines are added up by code', () => {
    const reading = readingSchema.parse(fakeReadPayslip({
      text: 'Hours: 25.00\nOvertime hours: 5.5\nStudent loan: £12.00\nUnion: 3.50\nGross pay: 400.00\nNet pay: 384.50',
    }));
    const { figures, quotes } = toFigures(reading);
    expect(figures).toMatchObject({ paidMinutes: 1830, otherDeductionsPence: 1550, grossPence: 40000, netPence: 38450 });
    expect(quotes.otherDeductionsPence).toBe('Student loan: £12.00; Union: 3.50');
  });
  test('a line that cannot be read leaves the figure empty, never a guess', () => {
    const { figures } = toFigures(readingSchema.parse(fakeReadPayslip({ text: 'Hours: 25.00\nOvertime hours: lots\nGross pay: about 400' })));
    expect(figures.paidMinutes).toBeNull();
    expect(figures.grossPence).toBeNull();
  });
  test('quotes are blanked too', () => {
    const { quotes } = toFigures({ grossPay: { value: '1.00', quote: 'QQ123456C gross 1.00' } });
    expect(quotes.grossPence).toBe(`${NI_MASK} gross 1.00`);
  });
});

test.describe('checks', () => {
  const slip = { grossPence: 38130, taxPence: 0, niPence: 0, pensionPence: 1144, otherDeductionsPence: null, netPence: 36986 };
  test('gross minus deductions equals net, to the penny', () => {
    expect(checkAddsUp(slip)).toEqual({ status: 'OK', deductionsPence: 1144, differencePence: 0 });
  });
  test('one penny out is flagged', () => {
    expect(checkAddsUp({ ...slip, netPence: 36987 })).toMatchObject({ status: 'MISMATCH', differencePence: -1 });
  });
  test('missing gross or net cannot be checked', () => {
    expect(checkAddsUp({ ...slip, netPence: null }).status).toBe('MISSING');
  });
  test('shifts vs payslip: Logged 32h / £406.72, paid 30h / £381.30', () => {
    const c = compareWithShifts({ minutes: 1920, grossPence: 40672 }, { minutes: 1800, grossPence: 38130 });
    expect(c).toMatchObject({ differenceMinutes: 120, differencePence: 2542, flagged: true });
  });
  test('differences of £1 or less are not flagged', () => {
    expect(compareWithShifts({ minutes: 60, grossPence: 1300 }, { minutes: 60, grossPence: 1200 }).flagged).toBe(false);
    expect(compareWithShifts({ minutes: 60, grossPence: 1301 }, { minutes: 60, grossPence: 1200 }).flagged).toBe(true);
  });
});

test.describe('encryption (AES-256-GCM)', () => {
  const key = randomBytes(32);
  const file = Buffer.from('%PDF-1.7 pretend payslip');
  test('round trip', () => {
    const enc = encryptFile(file, 'user1', key);
    expect(enc.iv).toHaveLength(12);
    expect(enc.tag).toHaveLength(16);
    expect(Buffer.compare(enc.data, file)).not.toBe(0);
    expect(Buffer.compare(decryptFile(enc, 'user1', key), file)).toBe(0);
  });
  test('a fresh IV every time', () => {
    expect(Buffer.compare(encryptFile(file, 'u', key).data, encryptFile(file, 'u', key).data)).not.toBe(0);
  });
  test('a changed byte, the wrong owner or the wrong key fails', () => {
    const enc = encryptFile(file, 'user1', key);
    const tampered = { ...enc, data: Buffer.from(enc.data) };
    tampered.data[0] ^= 1;
    expect(() => decryptFile(tampered, 'user1', key)).toThrow();
    expect(() => decryptFile(enc, 'user2', key)).toThrow();
    expect(() => decryptFile(enc, 'user1', randomBytes(32))).toThrow();
  });
});

test('file type comes from the first bytes', () => {
  expect(sniffFileType(Buffer.from('%PDF-1.4 ...'))?.type).toBe('application/pdf');
  expect(sniffFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.type).toBe('image/jpeg');
  expect(sniffFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.type).toBe('image/png');
  expect(sniffFileType(Buffer.from('<html>%PDF-'))).toBeNull();
  expect(sniffFileType(Buffer.alloc(0))).toBeNull();
});

test.describe('pay period from a pay date', () => {
  const weekly = { startDate: '2025-09-01', payFrequency: 'WEEKLY', paydayRule: 'FRI', arrearsPeriods: 1 };
  test('weekly, one week behind', () => {
    expect(guessPeriod(weekly, '2026-11-13')).toEqual({ start: '2026-11-02', end: '2026-11-08' });
  });
  test('monthly, last Friday, no arrears', () => {
    const monthly = { startDate: '2025-09-15', payFrequency: 'MONTHLY', paydayRule: 'LAST_FRI', arrearsPeriods: 0 };
    expect(guessPeriod(monthly, '2026-11-27')).toEqual({ start: '2026-11-01', end: '2026-11-30' });
  });
  test('a payday moved by a bank holiday still finds its period', () => {
    // Good Friday 3 Apr 2026: paid Thursday 2 Apr instead.
    expect(guessPeriod(weekly, '2026-04-02', new Set(['2026-04-03']))).toEqual({ start: '2026-03-23', end: '2026-03-29' });
  });
});
