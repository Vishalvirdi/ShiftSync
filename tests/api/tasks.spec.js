import { test, expect } from '@playwright/test';
import { newUser, createJob, cafeRosa } from '../helpers.js';

test('shift tasks: add, list, switch off, delete; checked and private', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'tasks');
  const job = await createJob(api, cafeRosa);

  const pan = await api.post('/api/tasks', { data: { jobId: job.id, label: 'Turn on the pan', atMins: 630 } });
  expect(pan.status()).toBe(201);
  const panTask = (await pan.json()).task;
  expect(panTask).toMatchObject({ label: 'Turn on the pan', atMins: 630, afterMins: null, repeatMins: null, enabled: true });
  await api.post('/api/tasks', { data: { jobId: job.id, label: 'Check fridge', afterMins: 0, repeatMins: 120 } });

  const list = (await (await api.get(`/api/tasks?jobId=${job.id}`)).json()).tasks;
  expect(list.map((t) => t.label)).toEqual(['Turn on the pan', 'Check fridge']);

  const off = await api.patch(`/api/tasks/${panTask.id}`, { data: { enabled: false } });
  expect((await off.json()).task.enabled).toBe(false);

  // Exactly one of a time or minutes after start.
  for (const bad of [
    { jobId: job.id, label: 'x' },
    { jobId: job.id, label: 'x', atMins: 600, afterMins: 10 },
    { jobId: job.id, label: '', atMins: 600 },
    { jobId: job.id, label: 'x', atMins: 1440 },
    { jobId: job.id, label: 'x', atMins: 600, repeatMins: 1 },
  ]) expect((await api.post('/api/tasks', { data: bad })).status()).toBe(400);
  expect((await api.patch(`/api/tasks/${panTask.id}`, { data: { afterMins: 10 } })).status()).toBe(400);
  expect((await api.patch(`/api/tasks/${panTask.id}`, { data: { atMins: null, afterMins: 10 } })).status()).toBe(200);

  const { api: other } = await newUser(playwright, baseURL, 'tasks-other');
  expect((await other.get(`/api/tasks?jobId=${job.id}`).then((r) => r.json())).tasks).toEqual([]);
  expect((await other.patch(`/api/tasks/${panTask.id}`, { data: { enabled: true } })).status()).toBe(404);
  expect((await other.delete(`/api/tasks/${panTask.id}`)).status()).toBe(404);
  expect((await other.post('/api/tasks', { data: { jobId: job.id, label: 'x', atMins: 600 } })).status()).toBe(400);

  expect((await api.delete(`/api/tasks/${panTask.id}`)).status()).toBe(204);
  expect((await (await api.get('/api/tasks')).json()).tasks).toHaveLength(1);
});

test('a shift saved from Shift mode keeps its source', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'shiftmode-src');
  const job = await createJob(api, cafeRosa);
  const res = await api.post('/api/shifts', { data: { jobId: job.id, date: '2026-12-07', start: '09:00', end: '17:00', breakMins: 30, source: 'SHIFT_MODE' } });
  expect(res.status()).toBe(201);
  expect((await res.json()).shift).toMatchObject({ source: 'SHIFT_MODE', minutes: 450 });
  expect((await api.post('/api/shifts', { data: { jobId: job.id, date: '2026-12-08', start: '09:00', end: '10:00', source: 'HACKED' } })).status()).toBe(400);
});
