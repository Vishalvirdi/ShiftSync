import { test, expect } from '@playwright/test';

test('GET /api/health returns ok', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});

test('unknown API route is a JSON 404, not the React page', async ({ request }) => {
  const res = await request.get('/api/nope');
  expect(res.status()).toBe(404);
  expect(res.headers()['content-type']).toContain('application/json');
});

test('does not advertise Express', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.headers()['x-powered-by']).toBeUndefined();
});
