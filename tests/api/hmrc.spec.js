import { test, expect } from '@playwright/test';
import pg from 'pg';
import { newUser, createJob, cafeRosa, freshMart } from '../helpers.js';
import { payslipPdf, pdfUpload, ROSA_PAYSLIP } from '../payslipFiles.js';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://shiftsync:shiftsync@localhost:5434/shiftsync';
async function db(sql, params) {
  const c = new pg.Client({ connectionString: DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.end();
  }
}

// Full OAuth round trip against the fake HMRC: connect -> sign-in page -> callback -> /tax-check.
async function connect(api) {
  const { url } = await (await api.post('/api/hmrc/connect')).json();
  expect(url).toContain('/api/hmrc/fake-authorize?');
  const res = await api.get(url);
  expect(new URL(res.url()).pathname + new URL(res.url()).search).toBe('/tax-check?hmrc=connected');
  return url;
}

async function confirmedPayslip(api, jobId, payDate) {
  const lines = ROSA_PAYSLIP.filter((l) => !l.startsWith('Period')).map((l) => (l.startsWith('Pay date') ? `Pay date: ${payDate}` : l));
  const slip = (await (await api.post('/api/payslips', { multipart: { jobId, file: pdfUpload(await payslipPdf(lines)) } })).json()).payslip;
  expect((await api.post(`/api/payslips/${slip.id}/confirm`)).status()).toBe(200);
}

test('connect, then the totals appear', async ({ playwright, baseURL }) => {
  const { api, email } = await newUser(playwright, baseURL, 'hmrc');
  const rosa = await createJob(api, cafeRosa);
  const fresh = await createJob(api, freshMart);
  // 2025/26 payslips: Café Rosa £381.30 x 2 = £762.60 (HMRC says £762.60), FreshMart £381.30 (HMRC says £1,285.00).
  await confirmedPayslip(api, rosa.id, '14/11/2025');
  await confirmedPayslip(api, rosa.id, '21/11/2025');
  await confirmedPayslip(api, fresh.id, '28/11/2025');

  expect(await (await api.get('/api/hmrc')).json()).toMatchObject({ mode: 'fake', connected: false });
  expect((await api.post('/api/hmrc/import', { data: { taxYear: 2025, utr: '1234567890' } })).status()).toBe(400); // connect first

  await connect(api);
  expect(await (await api.get('/api/hmrc')).json()).toMatchObject({ connected: true, utrEnding: null });

  expect((await api.post('/api/hmrc/import', { data: { taxYear: 2025 } })).status()).toBe(400); // no UTR yet
  expect((await api.post('/api/hmrc/import', { data: { taxYear: 2025, utr: '12345' } })).status()).toBe(400);
  const res = await api.post('/api/hmrc/import', { data: { taxYear: 2025, utr: '1234567890' } });
  expect(res.status(), await res.text()).toBe(201);
  const c = await res.json();
  expect(c).toMatchObject({ taxYear: 2025, label: '2025/26', imported: true, totals: { hmrcPayPence: 204760, payslipGrossPence: 114390 } });
  expect(c.employments.map((e) => [e.employerName, e.jobId, e.hmrcPayPence, e.payslipGrossPence, e.payslipCount, e.differencePence, e.flagged])).toEqual([
    ['Cafe Rosa Ltd', rosa.id, 76260, 76260, 2, 0, false],
    ['FreshMart Stores PLC', fresh.id, 128500, 38130, 1, 90370, true],
  ]);
  expect((await (await api.get('/api/hmrc')).json()).utrEnding).toBe('890');

  // Same figures on a later visit; the saved UTR is reused for the next import.
  expect((await (await api.get('/api/hmrc/tax-year?year=2025')).json()).totals.hmrcPayPence).toBe(204760);
  const again = await api.post('/api/hmrc/import', { data: { taxYear: 2025 } });
  expect(again.status()).toBe(201);
  // A fresh import replaces the rows (new ids) but keeps the job links.
  const reimported = await again.json();
  expect(reimported.employments.map((e) => e.jobId)).toEqual([rosa.id, fresh.id]);
  // HMRC has nothing yet for some years.
  expect((await api.post('/api/hmrc/import', { data: { taxYear: 2025, utr: '0000000000' } })).status()).toBe(404);

  // Unlink and relink a job.
  const id = reimported.employments[1].id;
  let r = await (await api.patch(`/api/hmrc/employments/${id}`, { data: { jobId: null } })).json();
  expect(r.employments[1]).toMatchObject({ jobId: null, differencePence: null });
  expect(r.unmatchedJobs).toEqual([{ jobId: fresh.id, employer: 'FreshMart', payslipGrossPence: 38130, payslipCount: 1 }]);
  r = await (await api.patch(`/api/hmrc/employments/${id}`, { data: { jobId: fresh.id } })).json();
  expect(r.employments[1].differencePence).toBe(90370);

  // Tokens are stored encrypted, never as plain text.
  const [row] = await db('SELECT "secretData", "secretIv" FROM "HmrcConnection" hc JOIN "User" u ON u.id = hc."userId" WHERE u.email = $1', [email]);
  expect(row.secretIv.length).toBe(12);
  expect(row.secretData.includes(Buffer.from('fake-access'))).toBe(false);
  expect(row.secretData.includes(Buffer.from('1234567890'))).toBe(false);

  // Someone else can't see or touch any of it.
  const { api: other } = await newUser(playwright, baseURL, 'hmrc-other');
  expect((await other.patch(`/api/hmrc/employments/${id}`, { data: { jobId: null } })).status()).toBe(404);
  expect((await (await other.get('/api/hmrc/tax-year?year=2025')).json()).imported).toBe(false);
});

test('a bad OAuth state value is rejected', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'hmrc-state');
  const noRedirect = { maxRedirects: 0 };
  const outcome = (res) => res.headers().location;

  // Never started here.
  expect(outcome(await api.get('/api/hmrc/callback?code=fake-code-x&state=abc', noRedirect))).toBe('/tax-check?hmrc=bad_state');

  // Started, but the state that comes back is wrong.
  const { url } = await (await api.post('/api/hmrc/connect')).json();
  const state = new URL(url).searchParams.get('state');
  expect(outcome(await api.get(`/api/hmrc/callback?code=fake-code-x&state=${state}x`, noRedirect))).toBe('/tax-check?hmrc=bad_state');
  // ...and that used it up: even the right state is refused now.
  expect(outcome(await api.get(`/api/hmrc/callback?code=fake-code-x&state=${state}`, noRedirect))).toBe('/tax-check?hmrc=bad_state');
  expect((await (await api.get('/api/hmrc')).json()).connected).toBe(false);

  // Someone else's state doesn't work in your session either.
  const { api: other } = await newUser(playwright, baseURL, 'hmrc-state-2');
  const theirs = new URL((await (await other.post('/api/hmrc/connect')).json()).url).searchParams.get('state');
  await api.post('/api/hmrc/connect');
  expect(outcome(await api.get(`/api/hmrc/callback?code=fake-code-x&state=${theirs}`, noRedirect))).toBe('/tax-check?hmrc=bad_state');

  // Signed out: back to login.
  const anon = await playwright.request.newContext({ baseURL });
  expect(outcome(await anon.get(`/api/hmrc/callback?code=x&state=${state}`, noRedirect))).toBe('/login');
  expect((await anon.post('/api/hmrc/connect', { headers: { Origin: baseURL } })).status()).toBe(401);
  await anon.dispose();
});

test('disconnect removes the tokens', async ({ playwright, baseURL }) => {
  const { api, email } = await newUser(playwright, baseURL, 'hmrc-off');
  await connect(api);
  await api.post('/api/hmrc/import', { data: { taxYear: 2025, utr: '1234567890' } });
  const count = async (table) =>
    Number((await db(`SELECT count(*) FROM "${table}" t JOIN "User" u ON u.id = t."userId" WHERE u.email = $1`, [email]))[0].count);
  expect(await count('HmrcConnection')).toBe(1);
  expect(await count('HmrcEmployment')).toBe(2);

  expect((await api.delete('/api/hmrc')).status()).toBe(204);
  expect(await count('HmrcConnection')).toBe(0);
  expect(await count('HmrcEmployment')).toBe(0);
  expect(await (await api.get('/api/hmrc')).json()).toMatchObject({ connected: false, utrEnding: null });
  expect((await api.post('/api/hmrc/import', { data: { taxYear: 2025, utr: '1234567890' } })).status()).toBe(400);
});
