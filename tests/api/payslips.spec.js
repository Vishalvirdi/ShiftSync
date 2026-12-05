import { test, expect } from '@playwright/test';
import pg from 'pg';
import sharp from 'sharp';
import { newUser, createJob, cafeRosa } from '../helpers.js';
import { payslipPdf, pdfUpload, ROSA_PAYSLIP } from '../payslipFiles.js';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://shiftsync:shiftsync@localhost:5434/shiftsync';
const rosaJob = { ...cafeRosa, initialRatePence: 1271 };

async function upload(api, jobId, buffer, name) {
  return api.post('/api/payslips', { multipart: { jobId, file: pdfUpload(buffer, name) } });
}
async function uploadOk(api, jobId, lines = ROSA_PAYSLIP) {
  const res = await upload(api, jobId, await payslipPdf(lines));
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).payslip;
}
const replaceLine = (label, line) => ROSA_PAYSLIP.map((l) => (l.startsWith(label) ? line : l));

test('upload, confirm, then download returns the identical file', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'slip');
  const job = await createJob(api, rosaJob);
  const original = await payslipPdf(ROSA_PAYSLIP);

  const res = await upload(api, job.id, original, 'Nov wk1 payslip.pdf');
  expect(res.status(), await res.text()).toBe(201);
  const slip = (await res.json()).payslip;
  expect(slip).toMatchObject({
    status: 'DRAFT', readBy: 'fake', jobId: job.id, mimeType: 'application/pdf', fileName: 'Nov wk1 payslip.pdf',
    payDate: '2026-11-13', periodStart: '2026-11-02', periodEnd: '2026-11-08', taxYear: '2026/27',
    paidMinutes: 1800, grossPence: 38130, taxPence: 0, niPence: 0, pensionPence: 1144, employerPensionPence: 686,
    netPence: 36986, ytdGrossPence: 521240, otherDeductionsPence: null,
    check: { status: 'OK', deductionsPence: 1144, differencePence: 0 },
  });
  expect(slip.quotes.grossPence).toBe('Gross pay: £381.30');
  // Drafts aren't in the way of anything until confirmed.
  const confirmed = await api.post(`/api/payslips/${slip.id}/confirm`);
  expect(confirmed.status()).toBe(200);
  expect((await confirmed.json()).payslip).toMatchObject({ status: 'CONFIRMED' });

  const dl = await api.get(`/api/payslips/${slip.id}/file`);
  expect(dl.status()).toBe(200);
  expect(dl.headers()['content-type']).toBe('application/pdf');
  expect(dl.headers()['content-disposition']).toContain('attachment; filename="Nov wk1 payslip.pdf"');
  expect(dl.headers()['cache-control']).toContain('no-store');
  expect(Buffer.compare(await dl.body(), original)).toBe(0);
});

test('the stored bytes are not the original bytes (encrypted)', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'enc');
  const job = await createJob(api, rosaJob);
  const original = await payslipPdf(ROSA_PAYSLIP);
  const slip = (await (await upload(api, job.id, original)).json()).payslip;

  const db = new pg.Client({ connectionString: DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query('SELECT "fileData", "fileIv", "fileTag", "quotes" FROM "Payslip" WHERE id = $1', [slip.id]);
    const { fileData, fileIv, fileTag, quotes } = rows[0];
    expect(fileData.length).toBe(original.length);
    expect(Buffer.compare(fileData, original)).not.toBe(0);
    expect(fileData.includes(Buffer.from('%PDF'))).toBe(false);
    expect(fileData.includes(Buffer.from('Gross pay'))).toBe(false);
    expect(fileIv.length).toBe(12);
    expect(fileTag.length).toBe(16);
    // Nothing read from the payslip holds the NI number or the employer reference.
    expect(JSON.stringify(quotes)).not.toMatch(/QQ ?12|123\/AB/);
  } finally {
    await db.end();
  }

  // The same file uploaded twice is encrypted differently (fresh IV each time).
  const again = (await (await upload(api, job.id, original)).json()).payslip;
  const db2 = new pg.Client({ connectionString: DATABASE_URL });
  await db2.connect();
  const { rows } = await db2.query('SELECT "fileData" FROM "Payslip" WHERE id = ANY($1) ORDER BY "createdAt"', [[slip.id, again.id]]);
  await db2.end();
  expect(Buffer.compare(rows[0].fileData, rows[1].fileData)).not.toBe(0);
});

test("a payslip that doesn't add up is flagged", async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'mismatch');
  const job = await createJob(api, rosaJob);
  const slip = await uploadOk(api, job.id, replaceLine('Net pay', 'Net pay: £370.00'));
  expect(slip.check).toEqual({ status: 'MISMATCH', deductionsPence: 1144, differencePence: -14 });

  // Fixing the misread figure clears the flag.
  const fixed = await api.patch(`/api/payslips/${slip.id}`, { data: { netPence: 36986 } });
  expect((await fixed.json()).payslip.check.status).toBe('OK');
});

test('the 2-hour shortfall shows', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'shortfall');
  const job = await createJob(api, rosaJob);
  // Logged: Mon–Thu 8 h each = 32 h at £12.71 = £406.72.
  for (const date of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) {
    const r = await api.post('/api/shifts', { data: { jobId: job.id, date, start: '09:00', end: '17:00' } });
    expect(r.status()).toBe(201);
  }
  const slip = await uploadOk(api, job.id);
  expect(slip.comparison).toMatchObject({
    periodStart: '2026-11-02',
    periodEnd: '2026-11-08',
    logged: { shiftCount: 4, minutes: 1920, grossPence: 40672 },
    paid: { minutes: 1800, grossPence: 38130 },
    differenceMinutes: 120,
    differencePence: 2542,
    flagged: true,
  });
  // Also in the list.
  const list = (await (await api.get('/api/payslips')).json()).payslips;
  expect(list[0].comparison.differencePence).toBe(2542);
});

test('another user gets 404 on download (and everything else)', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'owner');
  const job = await createJob(api, rosaJob);
  const slip = await uploadOk(api, job.id);

  const { api: other } = await newUser(playwright, baseURL, 'intruder');
  expect((await other.get(`/api/payslips/${slip.id}/file`)).status()).toBe(404);
  expect((await other.get(`/api/payslips/${slip.id}`)).status()).toBe(404);
  expect((await other.patch(`/api/payslips/${slip.id}`, { data: { netPence: 1 } })).status()).toBe(404);
  expect((await other.post(`/api/payslips/${slip.id}/confirm`)).status()).toBe(404);
  expect((await other.delete(`/api/payslips/${slip.id}`)).status()).toBe(404);
  expect((await (await other.get('/api/payslips')).json()).payslips).toEqual([]);
  // Nor can they upload against someone else's job.
  const res = await upload(other, job.id, await payslipPdf(ROSA_PAYSLIP));
  expect(res.status()).toBe(400);

  const anon = await playwright.request.newContext({ baseURL });
  expect((await anon.get(`/api/payslips/${slip.id}/file`)).status()).toBe(401);
  await anon.dispose();
});

test('only real PDFs, JPEGs and PNGs up to 5 MB', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'types');
  const job = await createJob(api, rosaJob);

  // Named .pdf, but it isn't one.
  const fake = await api.post('/api/payslips', { multipart: { jobId: job.id, file: { name: 'payslip.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ\x90\x00 not a pdf') } } });
  expect(fake.status()).toBe(415);

  const big = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(5 * 1024 * 1024)]);
  expect((await upload(api, job.id, big)).status()).toBe(413);

  expect((await api.post('/api/payslips', { multipart: { jobId: job.id } })).status()).toBe(400);

  // A photo is shrunk and stored as an image; the test reader can't read pictures, so you type the figures in.
  const photo = await sharp({ create: { width: 3000, height: 4000, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  const res = await api.post('/api/payslips', { multipart: { jobId: job.id, file: { name: 'IMG_0001.HEIC.jpg', mimeType: 'image/jpeg', buffer: photo } } });
  expect(res.status(), await res.text()).toBe(201);
  const slip = (await res.json()).payslip;
  expect(slip).toMatchObject({ mimeType: 'image/jpeg', readBy: 'none', grossPence: null, check: { status: 'MISSING' } });
  expect(slip.readError).toBeTruthy();
  const meta = await sharp(await (await api.get(`/api/payslips/${slip.id}/file`)).body()).metadata();
  expect(Math.max(meta.width, meta.height)).toBe(2000);
});

test('confirm needs the key figures; fill them in by hand', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'manual');
  const job = await createJob(api, rosaJob);
  const slip = await uploadOk(api, job.id, ['Just a letter, no figures']);

  const res = await api.post(`/api/payslips/${slip.id}/confirm`);
  expect(res.status()).toBe(400);
  expect((await res.json()).details.map((d) => d.path)).toEqual(['payDate', 'periodStart', 'periodEnd', 'grossPence', 'netPence']);

  const bad = await api.patch(`/api/payslips/${slip.id}`, { data: { periodStart: '2026-11-08', periodEnd: '2026-11-02' } });
  expect(bad.status()).toBe(400);
  expect((await api.patch(`/api/payslips/${slip.id}`, { data: { grossPence: 12.5 } })).status()).toBe(400);

  await api.patch(`/api/payslips/${slip.id}`, {
    data: { payDate: '2026-11-13', periodStart: '2026-11-02', periodEnd: '2026-11-08', grossPence: 38130, netPence: 38130 },
  });
  const ok = await api.post(`/api/payslips/${slip.id}/confirm`);
  expect(ok.status()).toBe(200);
  expect((await ok.json()).payslip).toMatchObject({ status: 'CONFIRMED', check: { status: 'OK' } });
});

test('no period printed: it is worked out from the pay date and pay cycle', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'period');
  const job = await createJob(api, rosaJob); // weekly, paid Fridays, one week behind
  const slip = await uploadOk(api, job.id, ROSA_PAYSLIP.filter((l) => !l.startsWith('Period')));
  expect(slip).toMatchObject({ payDate: '2026-11-13', periodStart: '2026-11-02', periodEnd: '2026-11-08' });
});

test('list by job and tax year', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'list');
  const rosa = await createJob(api, rosaJob);
  const other = await createJob(api, { ...rosaJob, employer: 'FreshMart' });
  await uploadOk(api, rosa.id);
  await uploadOk(api, rosa.id, replaceLine('Pay date', 'Pay date: 03/04/2026').filter((l) => !l.startsWith('Period')));
  await uploadOk(api, other.id);

  const all = (await (await api.get('/api/payslips')).json()).payslips;
  expect(all).toHaveLength(3);
  expect((await (await api.get(`/api/payslips?jobId=${rosa.id}`)).json()).payslips).toHaveLength(2);
  const y2026 = (await (await api.get(`/api/payslips?jobId=${rosa.id}&taxYear=2026`)).json()).payslips;
  expect(y2026.map((p) => p.payDate)).toEqual(['2026-11-13']);
  const y2025 = (await (await api.get('/api/payslips?taxYear=2025')).json()).payslips;
  expect(y2025.map((p) => [p.payDate, p.taxYear])).toEqual([['2026-04-03', '2025/26']]);
  expect((await api.get('/api/payslips?taxYear=26')).status()).toBe(400);

  // Deleting removes it.
  expect((await api.delete(`/api/payslips/${all[0].id}`)).status()).toBe(204);
  expect((await (await api.get('/api/payslips')).json()).payslips).toHaveLength(2);
});
