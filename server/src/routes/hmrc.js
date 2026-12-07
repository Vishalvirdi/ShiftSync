import { Router } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../db.js';
import { parse } from '../middleware/validate.js';
import { requireAuth } from '../middleware/security.js';
import { hmrcConnectLimiter } from '../middleware/rateLimits.js';
import { HttpError, notFound } from '../lib/errors.js';
import { toDbDate, todayUK } from '../lib/dates.js';
import { hmrcImportSchema, hmrcLinkSchema } from '../schemas.js';
import { hmrcClient, hmrcMode, hmrcTaxYear, HmrcError } from '../hmrc/HmrcClient.js';
import { accessToken, loadSecret, saveSecret } from '../hmrc/tokens.js';
import { matchJob } from '../hmrc/match.js';
import { taxYearOf } from '../pay/index.js';

export const hmrcRouter = Router();

const b64url = (buf) => buf.toString('base64url');
const STATE_TTL_MS = 10 * 60 * 1000; // HMRC's codes last 10 minutes too
const DIFFERENCE_LIMIT_PENCE = 100;

const redirectUri = (req) => process.env.HMRC_REDIRECT_URI || `${req.protocol}://${req.host}/api/hmrc/callback`;
const back = (res, outcome) => res.redirect(303, `/tax-check?hmrc=${outcome}`);
const sameString = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

function client() {
  const c = hmrcClient();
  if (!c) throw new HttpError(503, 'HMRC is not set up on this server');
  return c;
}

function toHttp(err) {
  if (err instanceof HmrcError) return new HttpError(err.status, err.message);
  return err;
}

// ---------- OAuth: start, HMRC's sign-in, and back ----------

// Starts sign-in: a fresh state (CSRF check) and PKCE verifier, kept in your session.
hmrcRouter.post('/connect', requireAuth, hmrcConnectLimiter, (req, res) => {
  const c = client();
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  req.session.hmrcAuth = { state, verifier, at: Date.now() };
  const codeChallenge = b64url(createHash('sha256').update(verifier).digest());
  res.json({ url: c.authorizeUrl({ state, redirectUri: redirectUri(req), codeChallenge }) });
});

// HMRC sends you back here (a plain GET, so the session cookie comes too: SameSite=Lax).
hmrcRouter.get('/callback', async (req, res) => {
  if (!req.session?.userId) return res.redirect(303, '/login');
  const pending = req.session.hmrcAuth;
  delete req.session.hmrcAuth; // one use only
  const { code, state, error } = req.query;
  if (!pending || Date.now() - pending.at > STATE_TTL_MS || !sameString(state, pending.state)) return back(res, 'bad_state');
  if (error) return back(res, 'denied');
  if (typeof code !== 'string' || !code) return back(res, 'failed');
  try {
    const tokens = await client().exchangeCode({ code, redirectUri: redirectUri(req), codeVerifier: pending.verifier });
    const old = await loadSecret(req.session.userId).catch(() => null);
    await saveSecret(req.session.userId, { ...tokens, utr: old?.secret.utr ?? null });
    return back(res, 'connected');
  } catch (err) {
    if (!(err instanceof HmrcError)) throw err;
    return back(res, 'failed');
  }
});

// HMRC_MODE=fake only: stands in for HMRC's sign-in page and sends you straight back.
hmrcRouter.get('/fake-authorize', requireAuth, (req, res) => {
  if (hmrcMode() !== 'fake') throw notFound();
  const { state, redirect_uri: to } = req.query;
  const url = new URL(String(to));
  url.searchParams.set('code', `fake-code-${b64url(randomBytes(6))}`);
  url.searchParams.set('state', String(state));
  res.redirect(303, url.pathname + url.search);
});

// ---------- status, import, compare ----------
hmrcRouter.use(requireAuth);

hmrcRouter.get('/', async (req, res) => {
  const loaded = await loadSecret(req.session.userId).catch(() => null);
  res.json({
    mode: hmrcMode(),
    connected: !!loaded,
    connectedAt: loaded?.row.connectedAt ?? null,
    utrEnding: loaded?.secret.utr ? loaded.secret.utr.slice(-3) : null,
  });
});

// Disconnect: deletes the tokens, the saved UTR and everything imported from HMRC.
hmrcRouter.delete('/', async (req, res) => {
  const userId = req.session.userId;
  await prisma.$transaction([
    prisma.hmrcConnection.deleteMany({ where: { userId } }),
    prisma.hmrcEmployment.deleteMany({ where: { userId } }),
  ]);
  res.status(204).end();
});

// Import a tax year's employments and pay from HMRC.
hmrcRouter.post('/import', async (req, res) => {
  const userId = req.session.userId;
  const { taxYear, utr: newUtr } = parse(hmrcImportSchema, req.body);
  const c = client();
  const year = hmrcTaxYear(taxYear);
  try {
    const { token, secret } = await accessToken(userId, c);
    const utr = newUtr ?? secret.utr;
    if (!utr) throw new HttpError(400, 'Invalid request', [{ path: 'utr', message: 'Enter your 10-digit UTR' }]);
    const [employments, income] = await Promise.all([c.employments(token, utr, year), c.income(token, utr, year)]);
    if (newUtr && newUtr !== secret.utr) await saveSecret(userId, { ...secret, utr: newUtr });

    const pay = new Map(income.map((i) => [i.employerPayeReference, i.payPence]));
    const refs = new Set([...employments.map((e) => e.employerPayeReference), ...pay.keys()]);
    const names = new Map(employments.map((e) => [e.employerPayeReference, e.employerName]));
    const jobs = await prisma.job.findMany({ where: { userId }, select: { id: true, employer: true } });
    const links = new Map(
      (await prisma.hmrcEmployment.findMany({ where: { userId, taxYear: year }, select: { employerPayeReference: true, jobId: true } })).map((e) => [e.employerPayeReference, e.jobId]),
    );

    await prisma.$transaction([
      prisma.hmrcEmployment.deleteMany({ where: { userId, taxYear: year } }),
      ...[...refs].map((ref) =>
        prisma.hmrcEmployment.create({
          data: {
            userId,
            taxYear: year,
            employerPayeReference: ref,
            employerName: names.get(ref) ?? null,
            payPence: pay.get(ref) ?? null,
            // Keep a link you set before; otherwise match by name.
            jobId: links.get(ref) ?? matchJob(names.get(ref), jobs),
          },
        }),
      ),
    ]);
    res.status(201).json(await comparison(userId, taxYear));
  } catch (err) {
    throw toHttp(err);
  }
});

const yearQuery = z.object({ year: z.coerce.number().int().min(2016).max(2100).optional() });

// HMRC's pay per employment vs the gross on your confirmed payslips for the linked job, same tax year.
async function comparison(userId, startYear) {
  const year = hmrcTaxYear(startYear);
  const from = `${startYear}-04-06`;
  const to = `${startYear + 1}-04-05`;
  const [employments, jobs, slips] = await Promise.all([
    prisma.hmrcEmployment.findMany({ where: { userId, taxYear: year }, orderBy: { employerPayeReference: 'asc' } }),
    prisma.job.findMany({ where: { userId }, select: { id: true, employer: true, colorIndex: true }, orderBy: { createdAt: 'asc' } }),
    prisma.payslip.groupBy({
      by: ['jobId'],
      where: { userId, status: 'CONFIRMED', payDate: { gte: toDbDate(from), lte: toDbDate(to) } },
      _sum: { grossPence: true },
      _count: { _all: true },
    }),
  ]);
  const byJob = new Map(slips.map((s) => [s.jobId, { grossPence: s._sum.grossPence ?? 0, count: s._count._all }]));
  const rows = employments.map((e) => {
    const mine = e.jobId ? byJob.get(e.jobId) ?? { grossPence: 0, count: 0 } : null;
    const differencePence = mine && e.payPence != null ? e.payPence - mine.grossPence : null;
    return {
      id: e.id,
      employerPayeReference: e.employerPayeReference,
      employerName: e.employerName,
      hmrcPayPence: e.payPence,
      jobId: e.jobId,
      payslipGrossPence: mine?.grossPence ?? null,
      payslipCount: mine?.count ?? 0,
      differencePence,
      flagged: differencePence != null && Math.abs(differencePence) > DIFFERENCE_LIMIT_PENCE,
    };
  });
  const linked = new Set(rows.map((r) => r.jobId).filter(Boolean));
  const unmatchedJobs = jobs
    .filter((j) => !linked.has(j.id) && byJob.has(j.id))
    .map((j) => ({ jobId: j.id, employer: j.employer, payslipGrossPence: byJob.get(j.id).grossPence, payslipCount: byJob.get(j.id).count }));
  return {
    taxYear: startYear,
    label: `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`,
    imported: employments.length > 0,
    importedAt: employments[0]?.importedAt ?? null,
    employments: rows,
    unmatchedJobs,
    totals: {
      hmrcPayPence: rows.reduce((t, r) => t + (r.hmrcPayPence ?? 0), 0),
      payslipGrossPence: [...byJob.values()].reduce((t, v) => t + v.grossPence, 0),
    },
  };
}

hmrcRouter.get('/tax-year', async (req, res) => {
  const { year } = parse(yearQuery, req.query);
  const start = year ?? Number(taxYearOf(todayUK()).start.slice(0, 4)) - 1; // default: last complete tax year
  res.json(await comparison(req.session.userId, start));
});

// Link an HMRC employment to one of your jobs (or unlink).
hmrcRouter.patch('/employments/:id', async (req, res) => {
  const userId = req.session.userId;
  const e = await prisma.hmrcEmployment.findFirst({ where: { id: req.params.id, userId } });
  if (!e) throw notFound();
  const { jobId } = parse(hmrcLinkSchema, req.body);
  if (jobId && !(await prisma.job.findFirst({ where: { id: jobId, userId }, select: { id: true } }))) {
    throw new HttpError(400, 'Invalid request', [{ path: 'jobId', message: 'Pick one of your jobs' }]);
  }
  await prisma.hmrcEmployment.update({ where: { id: e.id }, data: { jobId } });
  res.json(await comparison(userId, Number(e.taxYear.slice(0, 4))));
});
