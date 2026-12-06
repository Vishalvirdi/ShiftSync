import { Router } from 'express';
import multer from 'multer';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth } from '../middleware/security.js';
import { uploadLimiter } from '../middleware/rateLimits.js';
import { HttpError, notFound } from '../lib/errors.js';
import { fromDbDate, toDbDate } from '../lib/dates.js';
import { encryptFile, decryptFile, KEY_VERSION } from '../lib/fileCrypto.js';
import { shiftsWithPay, userJobs } from '../lib/shiftData.js';
import { prepareFile, readFigures } from '../payslips/read.js';
import { checkAddsUp, compareWithShifts } from '../payslips/check.js';
import { guessPeriod } from '../payslips/period.js';
import { updatePayslipSchema, payslipListSchema, PAYSLIP_FIGURES, PAYSLIP_DATES } from '../schemas.js';
import { aiMode } from '../ai/gemini.js';
import { syncContribution } from '../pension/sync.js';
import { bankHolidays, taxYearOf } from '../pay/index.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const DRAFT_DAYS = 7;

export const payslipsRouter = Router();
payslipsRouter.use(requireAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } });

// Never load the encrypted file unless downloading it.
const NO_FILE = { fileData: true, fileIv: true, fileTag: true };

const cleanName = (name, ext) => {
  const base = String(name || 'payslip').split(/[\\/]/).pop().replace(/[^\w .()-]/g, '_').replace(/\.[^.]*$/, '').slice(0, 80) || 'payslip';
  return `${base}.${ext}`;
};

function toDto(p, comparison) {
  const out = {
    id: p.id,
    jobId: p.jobId,
    status: p.status,
    fileName: p.fileName,
    mimeType: p.mimeType,
    fileSize: p.fileSize,
    ...Object.fromEntries(PAYSLIP_DATES.map((k) => [k, fromDbDate(p[k])])),
    ...Object.fromEntries(PAYSLIP_FIGURES.map((k) => [k, p[k]])),
    quotes: p.quotes ?? {},
    readBy: p.readBy,
    readError: p.readError,
    createdAt: p.createdAt,
    confirmedAt: p.confirmedAt,
  };
  out.taxYear = out.payDate ? taxYearOf(out.payDate).label : null;
  out.check = checkAddsUp(out);
  out.comparison = comparison ?? null;
  return out;
}

async function findOwn(req, { withFile = false } = {}) {
  const p = await prisma.payslip.findFirst({
    where: { id: req.params.id, userId: req.session.userId },
    ...(withFile ? {} : { omit: NO_FILE }),
  });
  if (!p) throw notFound();
  return p;
}

async function ownJob(userId, jobId) {
  const job = await prisma.job.findFirst({ where: { id: jobId, userId }, select: { id: true } });
  if (!job) throw new HttpError(400, 'Invalid request', [{ path: 'jobId', message: 'Pick one of your jobs' }]);
}

// Logged shifts for each payslip's job and period vs what it paid.
async function comparisons(userId, payslips) {
  const withPeriod = payslips.filter((p) => p.periodStart && p.periodEnd);
  const result = new Map();
  if (!withPeriod.length) return result;
  const from = withPeriod.map((p) => fromDbDate(p.periodStart)).sort()[0];
  const to = withPeriod.map((p) => fromDbDate(p.periodEnd)).sort().at(-1);
  const { shifts } = await shiftsWithPay(userId, from, to);
  for (const p of withPeriod) {
    const start = fromDbDate(p.periodStart);
    const end = fromDbDate(p.periodEnd);
    const mine = shifts.filter((s) => s.jobId === p.jobId && s.date >= start && s.date <= end && s.grossPence != null);
    const logged = { shiftCount: mine.length, minutes: mine.reduce((t, s) => t + s.minutes, 0), grossPence: mine.reduce((t, s) => t + s.grossPence, 0) };
    result.set(p.id, { periodStart: start, periodEnd: end, ...compareWithShifts(logged, { minutes: p.paidMinutes, grossPence: p.grossPence }) });
  }
  return result;
}

const withComparison = async (userId, p) => toDto(p, (await comparisons(userId, [p])).get(p.id));

function toDbPatch(patch) {
  const data = { ...patch };
  for (const k of PAYSLIP_DATES) if (k in data) data[k] = data[k] ? toDbDate(data[k]) : null;
  return data;
}

// ---------- upload: read it, save it encrypted as a draft for you to check ----------
payslipsRouter.post('/', uploadLimiter, upload.single('file'), async (req, res) => {
  const userId = req.session.userId;
  if (!req.file) throw new HttpError(400, 'Invalid request', [{ path: 'file', message: 'Choose a payslip file' }]);
  const jobId = String(req.body.jobId || '');
  await ownJob(userId, jobId);

  const file = await prepareFile(req.file.buffer);
  const { figures, quotes, readBy, readError } = await readFigures(file);

  // No period printed? Work it out from the pay date and the job's pay cycle.
  if (figures.payDate && !(figures.periodStart && figures.periodEnd)) {
    const job = (await userJobs(userId)).get(jobId);
    const period = guessPeriod(job, figures.payDate, bankHolidays());
    if (period) Object.assign(figures, { periodStart: period.start, periodEnd: period.end });
  }

  const enc = encryptFile(file.buffer, userId);
  const created = await prisma.payslip.create({
    data: {
      userId,
      jobId,
      fileName: cleanName(req.file.originalname, file.ext),
      mimeType: file.type,
      fileSize: file.buffer.length,
      fileData: enc.data,
      fileIv: enc.iv,
      fileTag: enc.tag,
      keyVersion: KEY_VERSION,
      ...toDbPatch(Object.fromEntries(Object.entries(figures).filter(([, v]) => v != null))),
      quotes,
      readBy,
      readError,
    },
    omit: NO_FILE,
  });

  // Tidy up drafts that were never confirmed.
  await prisma.payslip.deleteMany({
    where: { userId, status: 'DRAFT', createdAt: { lt: new Date(Date.now() - DRAFT_DAYS * 86_400_000) } },
  });

  res.status(201).json({ payslip: await withComparison(userId, created) });
});

payslipsRouter.get('/', async (req, res) => {
  const { jobId, taxYear } = parse(payslipListSchema, req.query);
  const where = { userId: req.session.userId, ...(jobId && { jobId }) };
  if (taxYear) {
    const y = Number(taxYear);
    where.payDate = { gte: toDbDate(`${y}-04-06`), lte: toDbDate(`${y + 1}-04-05`) };
  }
  const list = await prisma.payslip.findMany({ where, omit: NO_FILE, orderBy: [{ payDate: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }] });
  const cmp = await comparisons(req.session.userId, list);
  res.json({ payslips: list.map((p) => toDto(p, cmp.get(p.id))), aiMode: aiMode() });
});

payslipsRouter.get('/:id', async (req, res) => {
  res.json({ payslip: await withComparison(req.session.userId, await findOwn(req)) });
});

payslipsRouter.patch('/:id', async (req, res) => {
  const p = await findOwn(req);
  const patch = parse(updatePayslipSchema, req.body);
  if (patch.jobId) await ownJob(req.session.userId, patch.jobId);
  const start = patch.periodStart !== undefined ? patch.periodStart : fromDbDate(p.periodStart);
  const end = patch.periodEnd !== undefined ? patch.periodEnd : fromDbDate(p.periodEnd);
  if (start && end && start > end) throw new HttpError(400, 'Invalid request', [{ path: 'periodEnd', message: 'Period ends before it starts' }]);
  const updated = await prisma.payslip.update({ where: { id: p.id }, data: toDbPatch(patch), omit: NO_FILE });
  await syncContribution(p.id);
  res.json({ payslip: await withComparison(req.session.userId, updated) });
});

// You've checked the figures: keep it.
payslipsRouter.post('/:id/confirm', async (req, res) => {
  const p = await findOwn(req);
  const missing = ['payDate', 'periodStart', 'periodEnd', 'grossPence', 'netPence'].filter((k) => p[k] == null);
  if (missing.length) {
    throw new HttpError(400, 'Fill in the missing figures first', missing.map((path) => ({ path, message: 'Required' })));
  }
  const updated = await prisma.payslip.update({
    where: { id: p.id },
    data: { status: 'CONFIRMED', confirmedAt: p.confirmedAt ?? new Date() },
    omit: NO_FILE,
  });
  await syncContribution(p.id); // adds its pension contribution
  res.json({ payslip: await withComparison(req.session.userId, updated) });
});

payslipsRouter.delete('/:id', async (req, res) => {
  const p = await findOwn(req);
  await prisma.payslip.delete({ where: { id: p.id } });
  res.status(204).end();
});

// The original file, decrypted for its owner only.
payslipsRouter.get('/:id/file', async (req, res) => {
  const p = await findOwn(req, { withFile: true });
  let file;
  try {
    file = decryptFile({ data: p.fileData, iv: p.fileIv, tag: p.fileTag }, p.userId);
  } catch {
    throw new HttpError(500, "This file couldn't be decrypted");
  }
  res.set({
    'Content-Type': p.mimeType,
    'Content-Length': String(file.length),
    'Content-Disposition': `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="${p.fileName}"`,
    'Cache-Control': 'private, no-store',
  });
  res.end(file);
});
