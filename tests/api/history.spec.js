import { test, expect } from '@playwright/test';
import { newUser, createJob, cafeRosa, freshMart } from '../helpers.js';

// Dates relative to today (UK), so the feed's "upcoming" window always holds them.
const todayUK = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const compact = (iso) => iso.replaceAll('-', '');

const addShift = async (api, data) => {
  const res = await api.post('/api/shifts', { data });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).shift;
};
const getJob = async (api, id) => (await (await api.get(`/api/jobs/${id}`)).json()).job;

test('ending a job keeps its totals', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'endjob');
  const rosa = await createJob(api, cafeRosa); // £12.21/h
  await addShift(api, { jobId: rosa.id, date: '2025-10-06', start: '09:00', end: '17:00' }); // 8 h = £97.68
  await addShift(api, { jobId: rosa.id, date: '2025-10-07', start: '09:00', end: '13:30', breakMins: 30 }); // 4 h = £48.84

  const totals = { shiftCount: 2, minutes: 720, grossPence: 14652, avgRatePence: 1221, firstShift: '2025-10-06', lastShift: '2025-10-07' };
  expect((await getJob(api, rosa.id)).stats).toMatchObject(totals);

  // Can't end it before its last shift.
  const early = await api.patch(`/api/jobs/${rosa.id}`, { data: { endDate: '2025-10-06' } });
  expect(early.status()).toBe(400);
  expect((await early.json()).details).toEqual([expect.objectContaining({ path: 'endDate', message: expect.stringContaining('2025-10-07') })]);

  const ended = await api.patch(`/api/jobs/${rosa.id}`, { data: { endDate: '2025-10-31' } });
  expect(ended.status()).toBe(200);
  expect((await ended.json()).job).toMatchObject({ status: 'PAST', endDate: '2025-10-31' });

  expect((await getJob(api, rosa.id)).stats).toMatchObject(totals);
  const list = (await (await api.get('/api/jobs')).json()).jobs;
  expect(list.find((j) => j.id === rosa.id)).toMatchObject({ status: 'PAST', stats: totals });

  // Reopen: back to current, same totals.
  const reopened = await api.patch(`/api/jobs/${rosa.id}`, { data: { endDate: null } });
  expect((await reopened.json()).job.status).toBe('CURRENT');
  expect((await getJob(api, rosa.id)).stats).toMatchObject(totals);
});

test('job stats: this month, only worked shifts, and a job with none', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'stats');
  const fresh = await createJob(api, freshMart); // £12.85/h
  const rosa = await createJob(api, cafeRosa);
  const today = todayUK();
  await addShift(api, { jobId: fresh.id, date: today, start: '06:00', end: '09:00' }); // 3 h this month
  await addShift(api, { jobId: fresh.id, date: addDays(today, 10), start: '09:00', end: '17:00' }); // planned: not counted

  const list = (await (await api.get('/api/jobs')).json()).jobs;
  expect(list.find((j) => j.id === fresh.id).stats).toMatchObject({ shiftCount: 1, minutes: 180, thisMonthMinutes: 180, grossPence: 3855, avgRatePence: 1285 });
  expect(list.find((j) => j.id === rosa.id).stats).toMatchObject({ shiftCount: 0, minutes: 0, avgRatePence: null });
});

test("the ICS feed has next week's shifts, and an old token gets 404", async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'ics');
  const rosa = await createJob(api, cafeRosa);
  const nextWeek = addDays(todayUK(), 7);
  await addShift(api, { jobId: rosa.id, date: nextWeek, start: '10:00', end: '17:30', breakMins: 30, notes: 'Bring apron' });
  await addShift(api, { jobId: rosa.id, date: addDays(nextWeek, 1), start: '22:00', end: '06:00' });

  expect(await (await api.get('/api/calendar')).json()).toEqual({ enabled: false, createdAt: null });
  const created = await api.post('/api/calendar');
  expect(created.status()).toBe(201);
  const { url } = await created.json();
  expect(url).toMatch(/\/ics\/[A-Za-z0-9_-]{43}\.ics$/);
  expect((await (await api.get('/api/calendar')).json()).enabled).toBe(true);

  // A calendar app has no cookie: the token alone opens the feed.
  const anon = await playwright.request.newContext({ baseURL });
  const path = new URL(url).pathname;
  const feed = await anon.get(path);
  expect(feed.status()).toBe(200);
  expect(feed.headers()['content-type']).toContain('text/calendar');
  const ics = await feed.text();
  expect(ics).toContain('BEGIN:VCALENDAR');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(ics).toContain('SUMMARY:Café Rosa shift');
  expect(ics).toMatch(new RegExp(`DTSTART:${compact(nextWeek)}T\\d{6}Z`));
  // The night shift ends the next morning.
  expect(ics).toMatch(new RegExp(`DTEND:${compact(addDays(nextWeek, 2))}T\\d{6}Z`));
  expect(ics.replace(/\r\n /g, '')).toContain('Barista · 30 min unpaid break · Bring apron');

  // Regenerate: the old link is dead, the new one works.
  const { url: url2 } = await (await api.post('/api/calendar')).json();
  expect(url2).not.toBe(url);
  expect((await anon.get(path)).status()).toBe(404);
  expect((await anon.get(new URL(url2).pathname)).status()).toBe(200);

  // Turn off: the new link is dead too.
  expect((await api.delete('/api/calendar')).status()).toBe(204);
  expect((await anon.get(new URL(url2).pathname)).status()).toBe(404);

  // Rubbish tokens are a plain 404.
  for (const bad of ['nope', 'x'.repeat(43), 'x'.repeat(44), '%2E%2E']) expect((await anon.get(`/ics/${bad}.ics`)).status()).toBe(404);
  await anon.dispose();
});

test('calendar settings need a login', async ({ playwright, baseURL }) => {
  const anon = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  expect((await anon.get('/api/calendar')).status()).toBe(401);
  expect((await anon.post('/api/calendar')).status()).toBe(401);
  await anon.dispose();
});
