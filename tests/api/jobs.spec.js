import { test, expect } from '@playwright/test';
import { newUser, createJob, cafeRosa, freshMart } from '../helpers.js';

test('jobs need a login', async ({ request }) => {
  expect((await request.get('/api/jobs')).status()).toBe(401);
});

test('add two jobs, change one rate, and see both rates in its history', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'jobs');
  const rosa = await createJob(api, cafeRosa);
  const fresh = await createJob(api, freshMart);

  expect(rosa).toMatchObject({ employer: 'Café Rosa', status: 'CURRENT', colorIndex: 0, currentRatePence: 1221 });
  expect(fresh).toMatchObject({ colorIndex: 1, taxCode: '1257L', pensionMethod: 'NONE' });

  const res = await api.post(`/api/jobs/${rosa.id}/rates`, { data: { ratePence: 1271, effectiveFrom: '2026-04-01' } });
  expect(res.status()).toBe(201);
  const { job } = await res.json();

  // Newest first; the old rate is untouched.
  expect(job.rates.map((r) => [r.effectiveFrom, r.ratePence])).toEqual([
    ['2026-04-01', 1271],
    ['2025-09-01', 1221],
  ]);
  expect(job.currentRatePence).toBe(1271);

  const list = await (await api.get('/api/jobs')).json();
  expect(list.jobs).toHaveLength(2);
  expect((await (await api.get('/api/auth/me')).json()).user.activeJobs).toBe(2);
});

test('a future pay rise does not change the current rate yet', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'future');
  const job = await createJob(api);
  const res = await api.post(`/api/jobs/${job.id}/rates`, { data: { ratePence: 1400, effectiveFrom: '2099-01-01' } });
  expect((await res.json()).job.currentRatePence).toBe(1221);
});

test('rate rules: whole pence, not before the start, one rate per date', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'rates');
  const job = await createJob(api);
  const url = `/api/jobs/${job.id}/rates`;

  expect((await api.post(url, { data: { ratePence: 12.71, effectiveFrom: '2026-04-01' } })).status()).toBe(400);
  expect((await api.post(url, { data: { ratePence: 1300, effectiveFrom: '2025-01-01' } })).status()).toBe(400);
  expect((await api.post(url, { data: { ratePence: 1300, effectiveFrom: '2025-09-01' } })).status()).toBe(409);
  expect((await api.post(url, { data: { ratePence: 1300, effectiveFrom: 'next week' } })).status()).toBe(400);
});

test('there is no way to edit or delete a single rate', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'immutable');
  const job = await createJob(api);
  const rateId = job.rates[0].id;
  expect((await api.patch(`/api/jobs/${job.id}/rates/${rateId}`, { data: { ratePence: 1 } })).status()).toBe(404);
  expect((await api.delete(`/api/jobs/${job.id}/rates/${rateId}`)).status()).toBe(404);
  expect((await api.patch(`/api/jobs/${job.id}`, { data: { rates: [] } })).status()).toBe(400);
});

test('job validation', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'valid');
  const bad = [
    { ...cafeRosa, employer: '' },
    { ...cafeRosa, endDate: '2025-08-01' }, // before start
    { ...cafeRosa, paydayRule: 'LAST_DAY' }, // monthly rule on a weekly job
    { ...freshMart, paydayRule: 'DAY_31' }, // only up to 28, or LAST_DAY
    { ...cafeRosa, taxCode: 'hello world' },
    { ...cafeRosa, pensionPercentBp: 500 }, // no method picked
    { ...cafeRosa, initialRatePence: undefined },
    { ...cafeRosa, userId: 'someone-else' }, // unknown keys rejected
  ];
  for (const data of bad) {
    const res = await api.post('/api/jobs', { data });
    expect(res.status(), JSON.stringify(data)).toBe(400);
  }
});

test('edit a job, end it, and it becomes PAST', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'edit');
  const job = await createJob(api);

  let res = await api.patch(`/api/jobs/${job.id}`, { data: { title: 'Head barista', taxCode: 'br' } });
  expect(res.status()).toBe(200);
  expect((await res.json()).job).toMatchObject({ title: 'Head barista', taxCode: 'BR', employer: 'Café Rosa' });

  res = await api.patch(`/api/jobs/${job.id}`, { data: { endDate: '2026-01-31' } });
  expect((await res.json()).job.status).toBe('PAST');

  // Start can't move after the first rate, because rates are never edited.
  res = await api.patch(`/api/jobs/${job.id}`, { data: { startDate: '2025-10-01' } });
  expect(res.status()).toBe(400);
});

test("another user gets 404 for your job", async ({ playwright, baseURL }) => {
  const { api: alex } = await newUser(playwright, baseURL, 'alex');
  const { api: sam } = await newUser(playwright, baseURL, 'sam');
  const job = await createJob(alex);

  expect((await sam.get(`/api/jobs/${job.id}`)).status()).toBe(404);
  expect((await sam.patch(`/api/jobs/${job.id}`, { data: { title: 'Hacked' } })).status()).toBe(404);
  expect((await sam.post(`/api/jobs/${job.id}/rates`, { data: { ratePence: 1, effectiveFrom: '2026-01-01' } })).status()).toBe(404);
  expect((await sam.delete(`/api/jobs/${job.id}`)).status()).toBe(404);
  expect((await (await sam.get('/api/jobs')).json()).jobs).toEqual([]);

  // Still there, unchanged, for its owner.
  const mine = await (await alex.get(`/api/jobs/${job.id}`)).json();
  expect(mine.job.title).toBe('Barista');
  expect(mine.job.rates).toHaveLength(1);
});

test('delete a job removes it and its rates', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'delete');
  const job = await createJob(api);
  expect((await api.delete(`/api/jobs/${job.id}`)).status()).toBe(204);
  expect((await api.get(`/api/jobs/${job.id}`)).status()).toBe(404);
});
