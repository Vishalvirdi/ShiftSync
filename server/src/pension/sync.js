import { prisma } from '../db.js';
import { contributionFromPayslip } from './calc.js';

// Keep a payslip's PensionContribution in step with it: only confirmed payslips count.
export async function syncContribution(payslipId) {
  const p = await prisma.payslip.findUnique({
    where: { id: payslipId },
    select: { id: true, jobId: true, status: true, payDate: true, pensionPence: true, employerPensionPence: true, job: { select: { pensionMethod: true } } },
  });
  const c = p && p.status === 'CONFIRMED' && p.payDate ? contributionFromPayslip(p, p.job.pensionMethod) : null;
  if (!c) {
    await prisma.pensionContribution.deleteMany({ where: { payslipId } });
    return null;
  }
  const data = { jobId: p.jobId, date: p.payDate, ...c };
  return prisma.pensionContribution.upsert({ where: { payslipId }, create: { payslipId, ...data }, update: data });
}

// After a job's pension method changes, tax relief on its payslips changes too.
export async function syncJobContributions(jobId) {
  const slips = await prisma.payslip.findMany({ where: { jobId, status: 'CONFIRMED' }, select: { id: true } });
  for (const s of slips) await syncContribution(s.id);
}
