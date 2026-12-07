// Security review, row by row, against the running app. (Secrets, rate limits and the key
// change maths are in tests/logic/security.spec.js; each feature's own spec has its details.)
import { test, expect } from '@playwright/test';
import { randomBytes, createHash } from 'node:crypto';
import pg from 'pg';
import { newUser, createJob, cafeRosa } from '../helpers.js';
import { payslipPdf, pdfUpload, ROSA_PAYSLIP } from '../payslipFiles.js';

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://shiftsync:shiftsync@localhost:5434/shiftsync';
const rosa = { ...cafeRosa, initialRatePence: 1271, pensionMethod: 'RELIEF_AT_SOURCE', pensionPercentBp: 300 };

// A user with one of everything: job, shift, payslip, pension scheme and pot, task.
async function userWithEverything(playwright, baseURL, tag) {
  const { api, email } = await newUser(playwright, baseURL, tag);
  const job = await createJob(api, rosa);
  const shift = (await (await api.post('/api/shifts', { data: { jobId: job.id, date: '2026-11-03', start: '09:00', end: '17:00', breakMins: 30 } })).json()).shift;
  const payslipRes = await api.post('/api/payslips', { multipart: { jobId: job.id, file: pdfUpload(await payslipPdf(ROSA_PAYSLIP)) } });
  expect(payslipRes.status(), await payslipRes.text()).toBe(201);
  const payslip = (await payslipRes.json()).payslip;
  expect((await api.post(`/api/payslips/${payslip.id}/confirm`)).status()).toBe(200);
  expect((await api.put(`/api/pension/${job.id}/scheme`, { data: { provider: 'Nest', employerPercentBp: 300 } })).status()).toBe(200);
  expect((await api.post(`/api/pension/${job.id}/pots`, { data: { date: '2026-11-20', valuePence: 2150 } })).status()).toBe(201);
  const task = (await (await api.post('/api/tasks', { data: { jobId: job.id, label: 'Turn on the pan', atMins: 630 } })).json()).task;
  return { api, email, job, shift, payslip, task };
}

test.describe('headers', () => {
  test('pages: content security policy, no framing, no sniffing', async ({ request }) => {
    const res = await request.get('/');
    const h = res.headers();
    expect(h['content-security-policy']).toContain("script-src 'self'");
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['content-security-policy']).toContain("object-src 'none'");
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('same-origin');
    expect(h['x-powered-by']).toBeUndefined();
  });

  test('API answers are never cached', async ({ playwright, baseURL, request }) => {
    expect((await request.get('/api/auth/me')).headers()['cache-control']).toBe('no-store');
    const { api, job, payslip } = await userWithEverything(playwright, baseURL, 'nocache');
    for (const path of ['/api/jobs', `/api/jobs/${job.id}`, `/api/payslips/${payslip.id}/file`, '/api/account/export']) {
      expect((await api.get(path)).headers()['cache-control'], path).toMatch(/\bno-store\b/); // the file download also says "private"
    }
  });
});

test('every data route needs a login', async ({ request }) => {
  const routes = [
    ['get', '/api/jobs'], ['post', '/api/jobs'], ['get', '/api/jobs/x'], ['patch', '/api/jobs/x'], ['delete', '/api/jobs/x'], ['post', '/api/jobs/x/rates'],
    ['get', '/api/shifts'], ['post', '/api/shifts'], ['post', '/api/shifts/preview'], ['post', '/api/shifts/copy-week'], ['get', '/api/shifts/x'], ['patch', '/api/shifts/x'], ['delete', '/api/shifts/x'],
    ['get', '/api/dashboard'],
    ['get', '/api/calendar'], ['post', '/api/calendar'], ['delete', '/api/calendar'],
    ['get', '/api/payslips'], ['post', '/api/payslips'], ['get', '/api/payslips/x'], ['patch', '/api/payslips/x'], ['delete', '/api/payslips/x'], ['post', '/api/payslips/x/confirm'], ['get', '/api/payslips/x/file'],
    ['get', '/api/pension'], ['get', '/api/pension/reminders'], ['put', '/api/pension/x/scheme'], ['delete', '/api/pension/x/scheme'], ['post', '/api/pension/x/pots'], ['delete', '/api/pension/pots/x'],
    ['get', '/api/tasks'], ['post', '/api/tasks'], ['patch', '/api/tasks/x'], ['delete', '/api/tasks/x'],
    ['get', '/api/hmrc'], ['delete', '/api/hmrc'], ['post', '/api/hmrc/connect'], ['post', '/api/hmrc/import'], ['get', '/api/hmrc/tax-year'], ['patch', '/api/hmrc/employments/x'],
    ['get', '/api/account/export'], ['delete', '/api/account'],
    ['get', '/api/auth/me'], ['patch', '/api/auth/me'], ['post', '/api/auth/verify-email'], ['post', '/api/auth/resend-code'],
  ];
  const failures = [];
  for (const [method, path] of routes) {
    const res = await request[method](path, method === 'get' ? {} : { data: {} });
    if (res.status() !== 401) failures.push(`${method.toUpperCase()} ${path} -> ${res.status()}`);
  }
  expect(failures).toEqual([]);
});

test("another user can't see, change or delete any of your things (404), and your export has none of theirs", async ({ playwright, baseURL }) => {
  const me = await userWithEverything(playwright, baseURL, 'owner');
  const { api: other } = await newUser(playwright, baseURL, 'intruder');
  const { job, shift, payslip, task } = me;

  const attempts = [
    ['get', `/api/jobs/${job.id}`], ['patch', `/api/jobs/${job.id}`, { title: 'Hacked' }], ['post', `/api/jobs/${job.id}/rates`, { ratePence: 1, effectiveFrom: '2026-12-01' }], ['delete', `/api/jobs/${job.id}`],
    ['get', `/api/shifts/${shift.id}`], ['patch', `/api/shifts/${shift.id}`, { notes: 'x' }], ['delete', `/api/shifts/${shift.id}`],
    ['get', `/api/payslips/${payslip.id}`], ['get', `/api/payslips/${payslip.id}/file`], ['patch', `/api/payslips/${payslip.id}`, { grossPence: 1 }], ['post', `/api/payslips/${payslip.id}/confirm`], ['delete', `/api/payslips/${payslip.id}`],
    ['put', `/api/pension/${job.id}/scheme`, { provider: 'Hacked', employerPercentBp: 300 }], ['delete', `/api/pension/${job.id}/scheme`], ['post', `/api/pension/${job.id}/pots`, { date: '2026-11-21', valuePence: 1 }],
    ['patch', `/api/tasks/${task.id}`, { enabled: false }], ['delete', `/api/tasks/${task.id}`],
  ];
  const failures = [];
  for (const [method, path, data] of attempts) {
    const res = await other[method](path, data ? { data } : {});
    if (res.status() !== 404) failures.push(`${method.toUpperCase()} ${path} -> ${res.status()}`);
  }
  expect(failures).toEqual([]);

  // Lists only ever show your own.
  expect((await (await other.get('/api/jobs')).json()).jobs).toEqual([]);
  expect((await (await other.get('/api/payslips')).json()).payslips).toEqual([]);
  expect((await (await other.get(`/api/tasks?jobId=${job.id}`)).json()).tasks).toEqual([]);
  expect((await (await other.get('/api/pension')).json()).pensions).toEqual([]);

  // Nothing of mine changed.
  expect((await (await me.api.get(`/api/jobs/${job.id}`)).json()).job.title).toBe(rosa.title);
  expect((await me.api.get(`/api/shifts/${shift.id}`)).status()).toBe(200);
  expect((await (await me.api.get(`/api/payslips/${payslip.id}`)).json()).payslip).toMatchObject({ status: 'CONFIRMED', grossPence: 38130 });
  expect((await (await me.api.get(`/api/tasks?jobId=${job.id}`)).json()).tasks[0].enabled).toBe(true);
  const scheme = (await (await me.api.get('/api/pension')).json()).pensions[0].scheme;
  expect(scheme.provider).toBe('Nest');

  // The intruder's export is empty: header rows only, no payslip files.
  const { unzipSync, strFromU8 } = await import('fflate');
  const zip = unzipSync(new Uint8Array(await (await other.get('/api/account/export')).body()));
  expect(Object.keys(zip).filter((n) => n.startsWith('payslips/'))).toEqual([]);
  expect(strFromU8(zip['shifts.csv']).trim().split('\r\n')).toHaveLength(1);
  expect(strFromU8(zip['jobs.csv']).trim().split('\r\n')).toHaveLength(1);
});

test('change requests from other sites are blocked, including delete account', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'csrf');
  const evil = { Origin: 'https://evil.example' };
  expect((await api.delete('/api/account', { data: { password: 'correct-horse-battery' }, headers: evil })).status()).toBe(403);
  expect((await api.post('/api/jobs', { data: cafeRosa, headers: evil })).status()).toBe(403);
  // Still there.
  expect((await api.get('/api/auth/me')).status()).toBe(200);
});

test('the key-change script re-encrypts payslips and HMRC tokens', async ({ playwright, baseURL }) => {
  const { api, email, payslip } = await userWithEverything(playwright, baseURL, 'rotate');
  // Connect HMRC (fake) so there is an encrypted token blob too.
  const { url } = await (await api.post('/api/hmrc/connect')).json();
  await api.get(url);
  const original = Buffer.from(await (await api.get(`/api/payslips/${payslip.id}/file`)).body());

  process.env.DATABASE_URL ||= DATABASE_URL;
  const { prisma } = await import('../../server/src/db.js');
  const { rotateFileKey } = await import('../../server/src/lib/rotateKey.js');
  const { decryptFile } = await import('../../server/src/lib/fileCrypto.js');
  // The test server runs with the development key (no FILE_ENCRYPTION_KEY set).
  const oldKey = process.env.FILE_ENCRYPTION_KEY
    ? Buffer.from(process.env.FILE_ENCRYPTION_KEY, 'base64')
    : createHash('sha256').update('shiftsync-development-key-not-secret').digest();
  const newKey = randomBytes(32);
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });

  try {
    // A dry run changes nothing.
    const dry = await rotateFileKey({ prisma, oldKey, newKey, userId: user.id, dryRun: true });
    expect(dry.payslips).toMatchObject({ rotated: 1, failed: [] });
    expect((await api.get(`/api/payslips/${payslip.id}/file`)).status()).toBe(200);

    const report = await rotateFileKey({ prisma, oldKey, newKey, userId: user.id });
    expect(report.payslips).toEqual({ rotated: 1, alreadyNew: 0, failed: [] });
    expect(report['HMRC connections']).toEqual({ rotated: 1, alreadyNew: 0, failed: [] });

    const row = await prisma.payslip.findUniqueOrThrow({ where: { id: payslip.id } });
    expect(row.keyVersion).toBe(2);
    expect(Buffer.compare(decryptFile({ data: row.fileData, iv: row.fileIv, tag: row.fileTag }, user.id, newKey), original)).toBe(0);
    const conn = await prisma.hmrcConnection.findUniqueOrThrow({ where: { userId: user.id } });
    expect(JSON.parse(decryptFile({ data: conn.secretData, iv: conn.secretIv, tag: conn.secretTag }, user.id, newKey).toString()).accessToken).toBeTruthy();

    // The server still only has the old key, so it can no longer open them: proof they really changed.
    expect((await api.get(`/api/payslips/${payslip.id}/file`)).status()).toBe(500);

    // Running again is safe.
    const again = await rotateFileKey({ prisma, oldKey, newKey, userId: user.id });
    expect(again.payslips).toEqual({ rotated: 0, alreadyNew: 1, failed: [] });
  } finally {
    await prisma.$disconnect();
  }
});

test('passwords are stored as argon2 hashes, never as typed', async ({ playwright, baseURL }) => {
  const { email } = await newUser(playwright, baseURL, 'hash');
  const c = new pg.Client({ connectionString: DATABASE_URL });
  await c.connect();
  try {
    const [row] = (await c.query('SELECT "passwordHash" FROM "User" WHERE email = $1', [email])).rows;
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row.passwordHash).not.toContain('correct-horse-battery');
  } finally {
    await c.end();
  }
});
