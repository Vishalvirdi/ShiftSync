// Your data: "Download everything" and "Delete account".
import { test, expect } from '@playwright/test';
import pg from 'pg';
import { unzipSync, strFromU8 } from 'fflate';
import { newUser, createJob, cafeRosa, freshMart, PASSWORD } from '../helpers.js';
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

const rosa = { ...cafeRosa, initialRatePence: 1271, pensionMethod: 'RELIEF_AT_SOURCE', pensionPercentBp: 300 };
const csvRows = (zip, name) => strFromU8(zip[name]).trimEnd().split('\r\n');

async function exportZip(api) {
  const res = await api.get('/api/account/export');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('application/zip');
  expect(res.headers()['content-disposition']).toMatch(/^attachment; filename="shiftsync-export-\d{4}-\d{2}-\d{2}\.zip"$/);
  return unzipSync(new Uint8Array(await res.body()));
}

test('download everything: payslip files byte-for-byte, plus shifts, jobs and payslips as CSV', async ({ playwright, baseURL }) => {
  const { api, email } = await newUser(playwright, baseURL, 'export');
  const job = await createJob(api, rosa);
  await createJob(api, freshMart);
  await api.post(`/api/jobs/${job.id}/rates`, { data: { ratePence: 1300, effectiveFrom: '2026-12-01' } });
  await api.post('/api/shifts', { data: { jobId: job.id, date: '2026-11-03', start: '09:00', end: '17:00', breakMins: 30, notes: 'Covered for Sam, opened late' } });
  await api.post('/api/shifts', { data: { jobId: job.id, date: '2026-11-04', start: '09:00', end: '13:00', breakMins: 0, notes: '=HYPERLINK("http://evil.example")' } });
  const pdf = await payslipPdf(ROSA_PAYSLIP);
  const slip = (await (await api.post('/api/payslips', { multipart: { jobId: job.id, file: pdfUpload(pdf, 'rosa-nov.pdf') } })).json()).payslip;
  expect((await api.post(`/api/payslips/${slip.id}/confirm`)).status()).toBe(200);
  await api.put(`/api/pension/${job.id}/scheme`, { data: { provider: 'Nest', employerPercentBp: 300 } });
  await api.post(`/api/pension/${job.id}/pots`, { data: { date: '2026-11-20', valuePence: 2150 } });
  await api.post('/api/tasks', { data: { jobId: job.id, label: 'Turn on the pan', atMins: 630 } });

  const zip = await exportZip(api);
  expect(Object.keys(zip).sort()).toEqual([
    'README.txt', 'jobs.csv', 'pay-rates.csv', 'payslips.csv', `payslips/2026-11-13-cafe-rosa-${slip.id.slice(-6)}.pdf`,
    'pension-pots.csv', 'pension.csv', 'shift-tasks.csv', 'shifts.csv',
  ].sort());

  // The payslip comes back exactly as uploaded (decrypted).
  expect(Buffer.compare(Buffer.from(zip[`payslips/2026-11-13-cafe-rosa-${slip.id.slice(-6)}.pdf`]), pdf)).toBe(0);

  const shifts = csvRows(zip, 'shifts.csv');
  expect(shifts[0]).toBe('Date,Employer,Start,End,Break (min),Paid hours,Rate (£/h),Overtime hours,Gross (£),Logged with,Notes');
  expect(shifts[1]).toBe('2026-11-03,Café Rosa,09:00,17:00,30,7.50,12.71,0.00,95.33,By hand,"Covered for Sam, opened late"');
  // A note that would run as a formula in a spreadsheet is made safe.
  expect(shifts[2]).toBe(`2026-11-04,Café Rosa,09:00,13:00,0,4.00,12.71,0.00,50.84,By hand,"'=HYPERLINK(""http://evil.example"")"`);

  const jobs = csvRows(zip, 'jobs.csv');
  expect(jobs).toHaveLength(3);
  expect(jobs[1]).toMatch(/^Café Rosa,Barista,CURRENT,2025-09-01,,WEEKLY,FRI,1,1257L,RELIEF_AT_SOURCE,3.00,13.00,/); // the 1 Dec rise is the current rate
  expect(csvRows(zip, 'pay-rates.csv').slice(1)).toEqual(['Café Rosa,Barista,12.71,2025-09-01', 'Café Rosa,Barista,13.00,2026-12-01', 'FreshMart,Shop assistant,12.85,2025-09-15']);
  expect(csvRows(zip, 'payslips.csv')[1]).toBe(
    `2026-11-13,Café Rosa,Confirmed,2026-11-02,2026-11-08,30.00,381.30,0.00,0.00,11.44,6.86,,369.86,payslips/2026-11-13-cafe-rosa-${slip.id.slice(-6)}.pdf,rosa-nov.pdf`,
  );
  expect(csvRows(zip, 'pension.csv')[1]).toBe('2026-11-13,Café Rosa,11.44,6.86,2.86');
  expect(csvRows(zip, 'pension-pots.csv')[1]).toBe('2026-11-20,Café Rosa,Nest,21.50');
  expect(csvRows(zip, 'shift-tasks.csv')[1]).toBe('Café Rosa,Turn on the pan,10:30,,,yes');
  expect(strFromU8(zip['README.txt'])).toContain(`ShiftSync export for ${email}`);
});

test('download everything with nothing in the account still works', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'export-empty');
  const zip = await exportZip(api);
  expect(csvRows(zip, 'shifts.csv')).toHaveLength(1);
  expect(Object.keys(zip).some((n) => n.startsWith('payslips/'))).toBe(false);
});

test('delete account: needs your password, then everything is gone', async ({ playwright, baseURL }) => {
  const { api, email } = await newUser(playwright, baseURL, 'delete');
  const job = await createJob(api, rosa);
  await api.post(`/api/jobs/${job.id}/rates`, { data: { ratePence: 1300, effectiveFrom: '2026-12-01' } });
  await api.post('/api/shifts', { data: { jobId: job.id, date: '2026-11-03', start: '09:00', end: '17:00', breakMins: 30 } });
  const slip = (await (await api.post('/api/payslips', { multipart: { jobId: job.id, file: pdfUpload(await payslipPdf(ROSA_PAYSLIP)) } })).json()).payslip;
  await api.post(`/api/payslips/${slip.id}/confirm`);
  await api.put(`/api/pension/${job.id}/scheme`, { data: { provider: 'Nest', employerPercentBp: 300 } });
  await api.post(`/api/pension/${job.id}/pots`, { data: { date: '2026-11-20', valuePence: 2150 } });
  await api.post('/api/tasks', { data: { jobId: job.id, label: 'Turn on the pan', atMins: 630 } });
  await api.post('/api/calendar');
  const { url } = await (await api.post('/api/hmrc/connect')).json();
  await api.get(url);
  await api.post('/api/hmrc/import', { data: { taxYear: 2025, utr: '1234567890' } });

  // A second login on another device.
  const phone = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  expect((await phone.post('/api/auth/login', { data: { email, password: PASSWORD } })).status()).toBe(200);

  const [{ id: userId }] = await db('SELECT id FROM "User" WHERE email = $1', [email]);
  const counts = async () => {
    const [row] = await db(
      `SELECT
        (SELECT count(*) FROM "User" WHERE id = $1) AS users,
        (SELECT count(*) FROM "Job" WHERE "userId" = $1) AS jobs,
        (SELECT count(*) FROM "PayRate" WHERE "jobId" = $2) AS rates,
        (SELECT count(*) FROM "Shift" WHERE "jobId" = $2) AS shifts,
        (SELECT count(*) FROM "Payslip" WHERE "userId" = $1) AS payslips,
        (SELECT count(*) FROM "PensionContribution" WHERE "jobId" = $2) AS contributions,
        (SELECT count(*) FROM "PensionScheme" WHERE "jobId" = $2) AS schemes,
        (SELECT count(*) FROM "PotValue" p JOIN "PensionScheme" s ON s.id = p."schemeId" WHERE s."jobId" = $2) AS pots,
        (SELECT count(*) FROM "ShiftTask" WHERE "jobId" = $2) AS tasks,
        (SELECT count(*) FROM "IcsToken" WHERE "userId" = $1) AS calendar,
        (SELECT count(*) FROM "HmrcConnection" WHERE "userId" = $1) AS hmrc_tokens,
        (SELECT count(*) FROM "HmrcEmployment" WHERE "userId" = $1) AS hmrc_employments,
        (SELECT count(*) FROM "session" WHERE sess->>'userId' = $1) AS sessions`,
      [userId, job.id],
    );
    return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
  };
  const before = await counts();
  expect(before).toEqual({
    users: 1, jobs: 1, rates: 2, shifts: 1, payslips: 1, contributions: 1, schemes: 1, pots: 1,
    tasks: 1, calendar: 1, hmrc_tokens: 1, hmrc_employments: 2, sessions: 2,
  });

  // Wrong or missing password: nothing happens.
  const wrong = await api.delete('/api/account', { data: { password: 'not-my-password' } });
  expect(wrong.status()).toBe(400);
  expect((await wrong.json()).details).toEqual([{ path: 'password', message: 'That password is wrong' }]);
  expect((await api.delete('/api/account', { data: {} })).status()).toBe(400);
  expect(await counts()).toEqual(before);

  const res = await api.delete('/api/account', { data: { password: PASSWORD } });
  expect(res.status()).toBe(204);
  expect(res.headers()['set-cookie']).toMatch(/sid=;/);

  expect(Object.values(await counts()).every((n) => n === 0)).toBe(true);
  // Logged out everywhere, and the account can't be logged into.
  expect((await api.get('/api/auth/me')).status()).toBe(401);
  expect((await phone.get('/api/auth/me')).status()).toBe(401);
  expect((await phone.post('/api/auth/login', { data: { email, password: PASSWORD } })).status()).toBe(401);
});

test('delete account: the 6th wrong password gets 429', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'delete-brute');
  for (let i = 0; i < 5; i += 1) expect((await api.delete('/api/account', { data: { password: `guess-${i}` } })).status()).toBe(400);
  expect((await api.delete('/api/account', { data: { password: 'guess-6' } })).status()).toBe(429);
  expect((await api.get('/api/auth/me')).status()).toBe(200);
});

test("deleting one account leaves everyone else's alone", async ({ playwright, baseURL }) => {
  const { api: a } = await newUser(playwright, baseURL, 'delete-a');
  const { api: b } = await newUser(playwright, baseURL, 'delete-b');
  await createJob(a, rosa);
  const jobB = await createJob(b, rosa);
  expect((await a.delete('/api/account', { data: { password: PASSWORD } })).status()).toBe(204);
  expect((await b.get('/api/auth/me')).status()).toBe(200);
  expect((await b.get(`/api/jobs/${jobB.id}`)).status()).toBe(200);
});
