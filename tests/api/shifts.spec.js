import { test, expect } from '@playwright/test';
import { newUser, createJob, cafeRosa, freshMart } from '../helpers.js';

// Café Rosa: £12.21 from 1 Sep 2025, £12.71 from 1 Apr 2026 (added in setup).
async function setup(playwright, baseURL, tag) {
  const { api } = await newUser(playwright, baseURL, tag);
  const rosa = await createJob(api, cafeRosa);
  await api.post(`/api/jobs/${rosa.id}/rates`, { data: { ratePence: 1271, effectiveFrom: '2026-04-01' } });
  const fresh = await createJob(api, { ...freshMart, initialRatePence: 1285 });
  return { api, rosa, fresh };
}

const addShift = (api, data) => api.post('/api/shifts', { data });

test('add shifts and get hours, pay and week totals', async ({ playwright, baseURL }) => {
  const { api, rosa, fresh } = await setup(playwright, baseURL, 'shifts');

  const res = await addShift(api, { jobId: rosa.id, date: '2026-12-01', start: '10:00', end: '17:30', breakMins: 30 });
  expect(res.status()).toBe(201);
  expect((await res.json()).shift).toMatchObject({ minutes: 420, ratePence: 1271, grossPence: 8897, nightShift: false, source: 'MANUAL' });

  await addShift(api, { jobId: fresh.id, date: '2026-12-05', start: '22:00', end: '06:00', breakMins: 30, notes: 'Overnight stock' });

  const week = await (await api.get('/api/shifts?from=2026-11-30&to=2026-12-06')).json();
  expect(week.shifts.map((s) => [s.date, s.start, s.end, s.minutes, s.grossPence, s.nightShift])).toEqual([
    ['2026-12-01', '10:00', '17:30', 420, 8897, false],
    ['2026-12-05', '22:00', '06:00', 450, 9638, true],
  ]);
  expect(week.totals).toEqual({ minutes: 870, grossPence: 18535 });
  expect(week.hasAnyShifts).toBe(true);

  const empty = await (await api.get('/api/shifts?from=2026-12-07&to=2026-12-13')).json();
  expect(empty).toMatchObject({ shifts: [], totals: { minutes: 0, grossPence: 0 }, hasAnyShifts: true });
});

test('old shifts keep the old rate after a pay rise', async ({ playwright, baseURL }) => {
  const { api, rosa } = await setup(playwright, baseURL, 'oldrate');
  const res = await addShift(api, { jobId: rosa.id, date: '2026-03-31', start: '09:00', end: '17:00' });
  expect((await res.json()).shift).toMatchObject({ ratePence: 1221, grossPence: 9768 });
});

test('shift validation', async ({ playwright, baseURL }) => {
  const { api, rosa } = await setup(playwright, baseURL, 'shiftval');
  const ok = { jobId: rosa.id, date: '2026-12-01', start: '09:00', end: '17:00', breakMins: 0 };
  const cases = [
    [{ ...ok, end: '09:00' }, 'end'], // 0 minutes
    [{ ...ok, breakMins: 480 }, 'breakMins'], // break as long as the shift
    [{ ...ok, breakMins: 12.5 }, 'breakMins'],
    [{ ...ok, start: '9am' }, 'start'],
    [{ ...ok, date: '2025-08-01' }, 'date'], // before the job started
    [{ ...ok, jobId: 'not-mine' }, 'jobId'],
    [{ ...ok, extra: 1 }, ''],
  ];
  for (const [data, path] of cases) {
    const res = await addShift(api, data);
    expect(res.status(), JSON.stringify(data)).toBe(400);
    if (path) expect((await res.json()).details.map((d) => d.path)).toContain(path);
  }
});

test('overlapping shifts are refused, across jobs too', async ({ playwright, baseURL }) => {
  const { api, rosa, fresh } = await setup(playwright, baseURL, 'overlap');
  await addShift(api, { jobId: rosa.id, date: '2026-12-01', start: '22:00', end: '06:00' });

  const clash = await addShift(api, { jobId: fresh.id, date: '2026-12-02', start: '05:00', end: '09:00' });
  expect(clash.status()).toBe(409);
  expect((await clash.json()).error).toContain('Café Rosa');

  // Back to back is fine.
  expect((await addShift(api, { jobId: fresh.id, date: '2026-12-02', start: '06:00', end: '09:00' })).status()).toBe(201);
});

test('edit and delete a shift', async ({ playwright, baseURL }) => {
  const { api, rosa } = await setup(playwright, baseURL, 'editshift');
  const { shift } = await (await addShift(api, { jobId: rosa.id, date: '2026-12-01', start: '09:00', end: '13:00' })).json();

  const res = await api.patch(`/api/shifts/${shift.id}`, { data: { end: '14:00', notes: 'Stayed late' } });
  expect(res.status()).toBe(200);
  expect((await res.json()).shift).toMatchObject({ start: '09:00', end: '14:00', minutes: 300, notes: 'Stayed late' });

  // Editing a shift doesn't clash with its own old times.
  expect((await api.patch(`/api/shifts/${shift.id}`, { data: { start: '08:00' } })).status()).toBe(200);

  expect((await api.delete(`/api/shifts/${shift.id}`)).status()).toBe(204);
  expect((await api.get(`/api/shifts/${shift.id}`)).status()).toBe(404);
});

test("another user gets 404 for your shift and can't log shifts on your job", async ({ playwright, baseURL }) => {
  const { api, rosa } = await setup(playwright, baseURL, 'owner');
  const { api: other } = await newUser(playwright, baseURL, 'intruder');
  const { shift } = await (await addShift(api, { jobId: rosa.id, date: '2026-12-01', start: '09:00', end: '13:00' })).json();

  expect((await other.get(`/api/shifts/${shift.id}`)).status()).toBe(404);
  expect((await other.patch(`/api/shifts/${shift.id}`, { data: { end: '23:00' } })).status()).toBe(404);
  expect((await other.delete(`/api/shifts/${shift.id}`)).status()).toBe(404);
  expect((await addShift(other, { jobId: rosa.id, date: '2026-12-02', start: '09:00', end: '13:00' })).status()).toBe(400);
  expect((await (await other.get('/api/shifts?from=2026-11-30&to=2026-12-06')).json()).shifts).toEqual([]);
});

test('preview gives the live estimate without saving', async ({ playwright, baseURL }) => {
  const { api, fresh } = await setup(playwright, baseURL, 'preview');
  const res = await api.post('/api/shifts/preview', {
    data: { jobId: fresh.id, date: '2026-12-05', start: '22:00', end: '06:00', breakMins: 30 },
  });
  expect(await res.json()).toEqual({ minutes: 450, grossPence: 9638, ratePence: 1285, nightShift: true });
  expect((await (await api.get('/api/shifts?from=2026-11-30&to=2026-12-06')).json()).shifts).toEqual([]);

  const bad = await api.post('/api/shifts/preview', { data: { jobId: fresh.id, date: '2026-12-05', start: '10:00', end: '10:00' } });
  expect(bad.status()).toBe(400);
});

test('copy last week, skipping clashes', async ({ playwright, baseURL }) => {
  const { api, rosa, fresh } = await setup(playwright, baseURL, 'copy');
  await addShift(api, { jobId: rosa.id, date: '2026-11-23', start: '09:00', end: '17:00', breakMins: 30 });
  await addShift(api, { jobId: fresh.id, date: '2026-11-26', start: '13:00', end: '19:30' });
  await addShift(api, { jobId: rosa.id, date: '2026-12-03', start: '13:00', end: '18:00' }); // clashes with the copy of 26 Nov

  const res = await api.post('/api/shifts/copy-week', { data: { from: '2026-11-23', to: '2026-12-02' } }); // any day in the target week
  expect(res.status()).toBe(201);
  expect(await res.json()).toEqual({ copied: 1, skipped: 1 });

  const week = await (await api.get('/api/shifts?from=2026-11-30&to=2026-12-06')).json();
  expect(week.shifts.map((s) => [s.date, s.start, s.breakMins])).toEqual([
    ['2026-11-30', '09:00', 30],
    ['2026-12-03', '13:00', 0],
  ]);
});

test('jobs list shows the usual times from the latest shift', async ({ playwright, baseURL }) => {
  const { api, rosa } = await setup(playwright, baseURL, 'usual');
  await addShift(api, { jobId: rosa.id, date: '2026-11-01', start: '07:00', end: '12:00' });
  await addShift(api, { jobId: rosa.id, date: '2026-12-01', start: '08:00', end: '13:30', breakMins: 15 });
  const { jobs } = await (await api.get('/api/jobs')).json();
  expect(jobs.find((j) => j.id === rosa.id).usualShift).toEqual({ start: '08:00', end: '13:30', breakMins: 15 });
  expect(jobs.find((j) => j.id !== rosa.id).usualShift).toBeNull();
});

test('job extras: Sunday pay and overtime flow through to shift pay', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'extras');
  const job = await createJob(api, {
    ...cafeRosa, initialRatePence: 1000, sundayMultiplierBp: 15000, overtimeAfterMins: 600, overtimeMultiplierBp: 20000,
  });
  expect(job).toMatchObject({ sundayMultiplierBp: 15000, overtimeAfterMins: 600 });

  await addShift(api, { jobId: job.id, date: '2026-11-30', start: '08:00', end: '16:00' }); // Mon 8 h
  await addShift(api, { jobId: job.id, date: '2026-12-06', start: '08:00', end: '12:00' }); // Sun 4 h: 2 h normal week, 2 h overtime
  const week = await (await api.get('/api/shifts?from=2026-11-30&to=2026-12-06')).json();
  // Sunday: 2 h x £10 x 1.5 + 2 h x £10 x 2 (overtime beats Sunday) = £30 + £40
  expect(week.shifts.map((s) => s.grossPence)).toEqual([8000, 7000]);

  // Extras are validated as a set.
  const bad = await api.patch(`/api/jobs/${job.id}`, { data: { overtimeMultiplierBp: null } });
  expect(bad.status()).toBe(400);
});

test('range rules', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'range');
  expect((await api.get('/api/shifts?from=2026-12-07&to=2026-12-01')).status()).toBe(400);
  expect((await api.get('/api/shifts?from=2024-01-01&to=2026-12-01')).status()).toBe(400);
  expect((await api.get('/api/shifts')).status()).toBe(400);
});
