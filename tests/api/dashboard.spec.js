import { test, expect } from '@playwright/test';
import { newUser, createJob } from '../helpers.js';

// "As of" Sat 5 Dec 2026. Café Rosa weekly (Fri, 1 week behind, 1257L); FreshMart monthly (last Fri, BR).
async function seeded(playwright, baseURL, tag) {
  const { api } = await newUser(playwright, baseURL, tag);
  const rosa = await createJob(api, {
    employer: 'Café Rosa', title: 'Barista', startDate: '2025-09-01', payFrequency: 'WEEKLY', paydayRule: 'FRI', arrearsPeriods: 1, initialRatePence: 1271,
  });
  const fresh = await createJob(api, {
    employer: 'FreshMart', title: 'Shop assistant', startDate: '2025-09-01', payFrequency: 'MONTHLY', paydayRule: 'LAST_FRI', taxCode: 'BR', initialRatePence: 1285,
  });
  const add = (jobId, date, start, end, breakMins = 0) => api.post('/api/shifts', { data: { jobId, date, start, end, breakMins } });
  await add(rosa.id, '2026-12-01', '10:00', '17:30', 30); // 7 h  £88.97
  await add(rosa.id, '2026-12-03', '08:00', '13:30'); //       5.5 h £69.91
  await add(fresh.id, '2026-12-02', '13:00', '19:30', 30); //  6 h  £77.10
  await add(fresh.id, '2026-11-20', '09:00', '17:00'); //      8 h  £102.80 (November)
  await add(rosa.id, '2026-12-10', '09:00', '15:00'); //       future: not "so far"
  return { api, rosa, fresh };
}

test('month so far: totals, take-home estimate, tax year', async ({ playwright, baseURL }) => {
  const { api } = await seeded(playwright, baseURL, 'dash');
  const d = await (await api.get('/api/dashboard?period=month&date=2026-12-05')).json();

  expect(d.period).toMatchObject({ kind: 'month', start: '2026-12-01', end: '2026-12-31', minutes: 1110, grossPence: 23598, jobCount: 2 });
  expect(d.period.estimate.problems).toEqual([]);
  // Café Rosa is under the weekly tax and NI thresholds; FreshMart is BR, 20% of £77.10.
  expect(d.period.estimate.taxPence).toBe(1542);
  expect(d.period.estimate.takeHomePence).toBe(23598 - 1542);

  expect(d.taxYear).toMatchObject({ label: '2026/27', start: '2026-04-06', minutes: 1590, grossPence: 33878 });
  expect(d.comingUp.map((s) => s.date)).toEqual(['2026-12-10']);
  expect(d.hasAnyShifts).toBe(true);
});

test('week and tax-year periods', async ({ playwright, baseURL }) => {
  const { api } = await seeded(playwright, baseURL, 'dashweek');
  const week = await (await api.get('/api/dashboard?period=week&date=2026-12-05')).json();
  expect(week.period).toMatchObject({ start: '2026-11-30', end: '2026-12-06', grossPence: 23598 });
  const ty = await (await api.get('/api/dashboard?period=taxyear&date=2026-12-05')).json();
  expect(ty.period).toMatchObject({ start: '2026-04-06', grossPence: 33878 });
});

test('week start day setting changes the week', async ({ playwright, baseURL }) => {
  const { api } = await seeded(playwright, baseURL, 'dashsun');
  const res = await api.patch('/api/auth/me', { data: { weekStartDay: 0 } });
  expect((await res.json()).user.weekStartDay).toBe(0);
  const week = await (await api.get('/api/dashboard?period=week&date=2026-12-05')).json();
  expect(week.period).toMatchObject({ start: '2026-11-29', end: '2026-12-05' });
  expect((await api.patch('/api/auth/me', { data: { weekStartDay: 9 } })).status()).toBe(400);
});

test('payday forecast', async ({ playwright, baseURL }) => {
  const { api, rosa, fresh } = await seeded(playwright, baseURL, 'payday');
  const d = await (await api.get('/api/dashboard?period=month&date=2026-12-05')).json();
  const brief = d.paydays.map((p) => [p.jobId === rosa.id ? 'rosa' : 'fresh', p.payday, p.periodStart, p.grossPence]);
  expect(brief).toEqual([
    ['rosa', '2026-12-11', '2026-11-30', 15888], // week 30 Nov–6 Dec, paid a week later
    ['rosa', '2026-12-18', '2026-12-07', 7626], // planned shift on 10 Dec
    ['fresh', '2026-12-24', '2026-12-01', 7710], // last Friday is Christmas Day
  ]);
  expect(d.paydays.find((p) => p.jobId === fresh.id).takeHomePence).toBe(7710 - 1542);
});

test('charts: 8 weeks by job, 6 months', async ({ playwright, baseURL }) => {
  const { api, rosa, fresh } = await seeded(playwright, baseURL, 'charts');
  const { charts, jobs } = await (await api.get('/api/dashboard?date=2026-12-05')).json();
  expect(charts.weeks).toHaveLength(8);
  expect(charts.weeks.at(-1)).toMatchObject({ start: '2026-11-30', minutes: 1110, byJob: { [rosa.id]: 750, [fresh.id]: 360 } });
  expect(charts.months.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  expect(charts.months.at(-1).grossPence).toBe(23598 + 7626);
  expect(jobs.map((j) => j.employer)).toEqual(['Café Rosa', 'FreshMart']);
});

test('a rate below the minimum wage for your age is flagged', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'minwage'); // born June 2002: 24 in Dec 2026
  const job = await createJob(api, { employer: 'Cheap Co', title: 'Porter', startDate: '2026-06-01', payFrequency: 'WEEKLY', initialRatePence: 1200 });
  const d = await (await api.get('/api/dashboard?date=2026-12-05')).json();
  expect(d.warnings).toEqual([{ jobId: job.id, employer: 'Cheap Co', date: '2026-12-05', age: 24, minimumPence: 1271, ratePence: 1200 }]);
});

test("a tax code we can't estimate is reported, not guessed", async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'kcode');
  const job = await createJob(api, { employer: 'K Ltd', title: 'Clerk', startDate: '2026-06-01', payFrequency: 'WEEKLY', taxCode: 'K475', initialRatePence: 1300 });
  await api.post('/api/shifts', { data: { jobId: job.id, date: '2026-12-01', start: '09:00', end: '17:00' } });
  const d = await (await api.get('/api/dashboard?date=2026-12-05')).json();
  expect(d.period.estimate.problems).toEqual([{ jobId: job.id, employer: 'K Ltd', error: "Can't estimate tax for code K475" }]);
});

test('dashboard needs a login and a valid date', async ({ playwright, baseURL, request }) => {
  expect((await request.get('/api/dashboard')).status()).toBe(401);
  const { api } = await newUser(playwright, baseURL, 'dashbad');
  expect((await api.get('/api/dashboard?date=yesterday')).status()).toBe(400);
  expect((await api.get('/api/dashboard?period=year')).status()).toBe(400);
});
