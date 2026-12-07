// "Download everything": one ZIP with your payslip files (decrypted) and your data as CSV.
// Payslip files are already compressed (PDF/JPEG/PNG), so they're stored as-is; CSVs are deflated.
import { zipSync, strToU8 } from 'fflate';
import { prisma } from '../db.js';
import { decryptFile } from '../lib/fileCrypto.js';
import { fromDbDate, todayUK, jobStatus } from '../lib/dates.js';
import { shiftsWithPay, userShifts } from '../lib/shiftData.js';
import { ShiftError, formatTime } from '../pay/index.js';
import { toCsv, pounds, hours, percent } from '../lib/csv.js';

const EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'job';

async function allShifts(userId) {
  const span = await prisma.shift.aggregate({ where: { job: { userId } }, _min: { date: true }, _max: { date: true } });
  if (!span._min.date) return [];
  const from = fromDbDate(span._min.date);
  const to = fromDbDate(span._max.date);
  try {
    return (await shiftsWithPay(userId, from, to)).shifts;
  } catch (err) {
    // A shift the pay rules can't price (shouldn't happen): export the times anyway, without pay.
    if (!(err instanceof ShiftError)) throw err;
    return userShifts(userId, from, to);
  }
}

export async function buildExport(userId) {
  const [user, jobs, shifts, payslips, contributions, hmrc] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.job.findMany({
      where: { userId },
      include: { payRates: { orderBy: { effectiveFrom: 'asc' } }, tasks: true, pensionScheme: { include: { potValues: { orderBy: { date: 'asc' } } } } },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
    }),
    allShifts(userId),
    prisma.payslip.findMany({
      where: { userId },
      omit: { fileData: true, fileIv: true, fileTag: true },
      orderBy: [{ payDate: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.pensionContribution.findMany({ where: { job: { userId } }, orderBy: { date: 'asc' } }),
    prisma.hmrcEmployment.findMany({ where: { userId }, orderBy: [{ taxYear: 'asc' }, { employerPayeReference: 'asc' }] }),
  ]);
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const employer = (jobId) => jobById.get(jobId)?.employer ?? '';
  const files = {};
  const problems = [];

  // Payslip files, one at a time so only one decrypted file is in memory besides the ZIP.
  const fileNames = new Map();
  for (const p of payslips) {
    const name = `payslips/${fromDbDate(p.payDate) ?? 'no-date'}-${slug(employer(p.jobId))}-${p.id.slice(-6)}.${EXT[p.mimeType] ?? 'bin'}`;
    const enc = await prisma.payslip.findUnique({ where: { id: p.id }, select: { fileData: true, fileIv: true, fileTag: true } });
    try {
      files[name] = [new Uint8Array(decryptFile({ data: enc.fileData, iv: enc.fileIv, tag: enc.fileTag }, userId)), { level: 0 }];
      fileNames.set(p.id, name);
    } catch {
      problems.push(`${p.fileName} (uploaded ${p.createdAt.toISOString().slice(0, 10)}) couldn't be decrypted.`);
    }
  }

  const csv = (name, columns, rows) => {
    files[name] = strToU8(toCsv(columns, rows));
  };

  csv('jobs.csv', [
    { header: 'Employer', value: (j) => j.employer },
    { header: 'Job title', value: (j) => j.title },
    { header: 'Status', value: (j) => jobStatus(fromDbDate(j.endDate)) },
    { header: 'Start date', value: (j) => fromDbDate(j.startDate) },
    { header: 'End date', value: (j) => fromDbDate(j.endDate) },
    { header: 'Pay frequency', value: (j) => j.payFrequency },
    { header: 'Payday rule', value: (j) => j.paydayRule },
    { header: 'Periods in arrears', value: (j) => j.arrearsPeriods },
    { header: 'Tax code', value: (j) => j.taxCode },
    { header: 'Pension method', value: (j) => j.pensionMethod },
    { header: 'Pension %', value: (j) => percent(j.pensionPercentBp) },
    { header: 'Current rate (£/h)', value: (j) => pounds(j.payRates.filter((r) => fromDbDate(r.effectiveFrom) <= todayUK()).at(-1)?.ratePence ?? j.payRates[0]?.ratePence) },
    { header: 'Sunday ×', value: (j) => j.sundayMultiplierBp && (j.sundayMultiplierBp / 10000).toFixed(2) },
    { header: 'Bank holiday ×', value: (j) => j.bankHolidayMultiplierBp && (j.bankHolidayMultiplierBp / 10000).toFixed(2) },
    { header: 'Night ×', value: (j) => j.nightMultiplierBp && (j.nightMultiplierBp / 10000).toFixed(2) },
    { header: 'Night from', value: (j) => j.nightMultiplierBp && formatTime(j.nightStartMins ?? 1320) },
    { header: 'Night until', value: (j) => j.nightMultiplierBp && formatTime(j.nightEndMins ?? 360) },
    { header: 'Overtime after (h/week)', value: (j) => hours(j.overtimeAfterMins) },
    { header: 'Overtime ×', value: (j) => j.overtimeMultiplierBp && (j.overtimeMultiplierBp / 10000).toFixed(2) },
  ], jobs);

  csv('pay-rates.csv', [
    { header: 'Employer', value: (r) => r.employer },
    { header: 'Job title', value: (r) => r.title },
    { header: 'Rate (£/h)', value: (r) => pounds(r.ratePence) },
    { header: 'From', value: (r) => fromDbDate(r.effectiveFrom) },
  ], jobs.flatMap((j) => j.payRates.map((r) => ({ ...r, employer: j.employer, title: j.title }))));

  csv('shifts.csv', [
    { header: 'Date', value: (s) => s.date },
    { header: 'Employer', value: (s) => employer(s.jobId) },
    { header: 'Start', value: (s) => s.start },
    { header: 'End', value: (s) => s.end },
    { header: 'Break (min)', value: (s) => s.breakMins },
    { header: 'Paid hours', value: (s) => hours(s.minutes) },
    { header: 'Rate (£/h)', value: (s) => pounds(s.ratePence) },
    { header: 'Overtime hours', value: (s) => hours(s.overtimeMinutes) },
    { header: 'Gross (£)', value: (s) => pounds(s.grossPence) },
    { header: 'Logged with', value: (s) => (s.source === 'SHIFT_MODE' ? 'Shift mode' : 'By hand') },
    { header: 'Notes', value: (s) => s.notes },
  ], shifts);

  csv('payslips.csv', [
    { header: 'Pay date', value: (p) => fromDbDate(p.payDate) },
    { header: 'Employer', value: (p) => employer(p.jobId) },
    { header: 'Status', value: (p) => (p.status === 'CONFIRMED' ? 'Confirmed' : 'Not checked yet') },
    { header: 'Period start', value: (p) => fromDbDate(p.periodStart) },
    { header: 'Period end', value: (p) => fromDbDate(p.periodEnd) },
    { header: 'Paid hours', value: (p) => hours(p.paidMinutes) },
    { header: 'Gross (£)', value: (p) => pounds(p.grossPence) },
    { header: 'Tax (£)', value: (p) => pounds(p.taxPence) },
    { header: 'NI (£)', value: (p) => pounds(p.niPence) },
    { header: 'Pension (£)', value: (p) => pounds(p.pensionPence) },
    { header: 'Employer pension (£)', value: (p) => pounds(p.employerPensionPence) },
    { header: 'Other deductions (£)', value: (p) => pounds(p.otherDeductionsPence) },
    { header: 'Net (£)', value: (p) => pounds(p.netPence) },
    { header: 'File', value: (p) => fileNames.get(p.id) ?? "couldn't be decrypted" },
    { header: 'Original file name', value: (p) => p.fileName },
  ], payslips);

  csv('pension.csv', [
    { header: 'Date', value: (c) => fromDbDate(c.date) },
    { header: 'Employer', value: (c) => employer(c.jobId) },
    { header: 'You (£)', value: (c) => pounds(c.employeePence) },
    { header: 'Employer (£)', value: (c) => pounds(c.employerPence) },
    { header: 'Tax relief (£)', value: (c) => pounds(c.reliefPence) },
  ], contributions);

  csv('pension-pots.csv', [
    { header: 'Date', value: (v) => fromDbDate(v.date) },
    { header: 'Employer', value: (v) => v.employer },
    { header: 'Provider', value: (v) => v.provider },
    { header: 'Pot value (£)', value: (v) => pounds(v.valuePence) },
  ], jobs.flatMap((j) => (j.pensionScheme?.potValues ?? []).map((v) => ({ ...v, employer: j.employer, provider: j.pensionScheme.provider }))));

  csv('shift-tasks.csv', [
    { header: 'Employer', value: (t) => t.employer },
    { header: 'Task', value: (t) => t.label },
    { header: 'At', value: (t) => (t.atMins != null ? formatTime(t.atMins) : null) },
    { header: 'Minutes after start', value: (t) => t.afterMins },
    { header: 'Repeat every (min)', value: (t) => t.repeatMins },
    { header: 'On', value: (t) => (t.enabled ? 'yes' : 'no') },
  ], jobs.flatMap((j) => j.tasks.map((t) => ({ ...t, employer: j.employer }))));

  if (hmrc.length) {
    csv('hmrc-employments.csv', [
      { header: 'Tax year', value: (e) => e.taxYear },
      { header: 'Employer (HMRC)', value: (e) => e.employerName },
      { header: 'Employer PAYE reference', value: (e) => e.employerPayeReference },
      { header: 'Pay (£)', value: (e) => pounds(e.payPence) },
      { header: 'Your job', value: (e) => (e.jobId ? employer(e.jobId) : null) },
    ], hmrc);
  }

  const today = todayUK();
  files['README.txt'] = strToU8([
    `ShiftSync export for ${user.email}, ${today}.`,
    '',
    'payslips/          your payslip files, decrypted, as you uploaded them',
    'jobs.csv           your jobs and their pay rules',
    'pay-rates.csv      every pay rate and the date it started',
    'shifts.csv         every shift with paid hours and gross pay (worked out from your rates)',
    'payslips.csv       the figures from each payslip',
    'pension.csv        pension paid in, from confirmed payslips',
    'pension-pots.csv   pot values you typed in',
    'shift-tasks.csv    your Shift mode reminders',
    ...(hmrc.length ? ['hmrc-employments.csv  employments imported from HMRC'] : []),
    '',
    'Money is in pounds. Hours are decimal (7.50 = 7 h 30 min).',
    ...(problems.length ? ['', 'Problems:', ...problems] : []),
    '',
  ].join('\r\n'));

  return { fileName: `shiftsync-export-${today}.zip`, zip: Buffer.from(zipSync(files, { level: 6 })) };
}
