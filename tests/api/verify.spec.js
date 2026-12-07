// Stage 12: new accounts must type in a code emailed to them before they can use the app.
import { test, expect } from '@playwright/test';
import pg from 'pg';
import { uniqueEmail, lastCode, PASSWORD, cafeRosa } from '../helpers.js';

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

// Registered and logged in, but the email isn't checked yet.
async function unverifiedUser(playwright, baseURL, tag) {
  const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  const email = uniqueEmail(tag);
  const res = await api.post('/api/auth/register', { data: { email, password: PASSWORD, birthMonth: 6, birthYear: 2002 } });
  expect(res.status()).toBe(201);
  const body = await res.json();
  expect(body).toMatchObject({ emailSent: true, user: { email, emailVerified: false } });
  return { api, email, userId: body.user.id };
}
const verify = (api, code) => api.post('/api/auth/verify-email', { data: { code } });
const wrongCode = (code) => (code === '000000' ? '111111' : '000000');

test('sign-up emails a code; until it is typed in, only the sign-in pages work', async ({ playwright, baseURL }) => {
  const { api, email } = await unverifiedUser(playwright, baseURL, 'verify');

  const { emails } = await (await api.get(`/api/test/emails?to=${encodeURIComponent(email)}`)).json();
  expect(emails).toHaveLength(1);
  expect(emails[0].subject).toMatch(/^\d{6} is your ShiftSync code$/);
  expect(emails[0].text).toContain('It works for 10 minutes');

  // Locked out of everything else.
  for (const [method, path] of [['get', '/api/jobs'], ['post', '/api/jobs'], ['get', '/api/shifts'], ['get', '/api/payslips'], ['get', '/api/dashboard'], ['get', '/api/account/export'], ['post', '/api/hmrc/connect'], ['patch', '/api/auth/me']]) {
    const res = await api[method](path, method === 'get' ? {} : { data: {} });
    expect(res.status(), `${method} ${path}`).toBe(403);
    expect((await res.json()).details).toEqual([{ path: 'email', message: 'VERIFY_EMAIL' }]);
  }
  // But "who am I" works, so the app can show the code page.
  expect((await (await api.get('/api/auth/me')).json()).user).toMatchObject({ email, emailVerified: false });

  const ok = await verify(api, await lastCode(api, email));
  expect(ok.status()).toBe(200);
  expect((await ok.json()).user.emailVerified).toBe(true);
  expect((await api.get('/api/jobs')).status()).toBe(200);
  expect((await api.post('/api/jobs', { data: cafeRosa })).status()).toBe(201);

  // Verified stays verified after logging out and in again.
  await api.post('/api/auth/logout');
  const login = await api.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect((await login.json()).user.emailVerified).toBe(true);
  expect((await api.get('/api/jobs')).status()).toBe(200);
  // Asking for a code now makes no sense.
  expect((await api.post('/api/auth/resend-code')).status()).toBe(400);
});

test('the code is stored only as a hash, and works once', async ({ playwright, baseURL }) => {
  const { api, email, userId } = await unverifiedUser(playwright, baseURL, 'verify-hash');
  const code = await lastCode(api, email);
  const [row] = await db('SELECT "codeHash", "expiresAt", "createdAt" FROM "EmailCode" WHERE "userId" = $1', [userId]);
  expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
  expect(row.codeHash).not.toContain(code);
  const minutes = (row.expiresAt - row.createdAt) / 60_000;
  expect(minutes).toBeCloseTo(10, 0);

  expect((await verify(api, code)).status()).toBe(200);
  // All codes are gone once you're verified.
  expect(await db('SELECT id FROM "EmailCode" WHERE "userId" = $1', [userId])).toEqual([]);
});

test('wrong codes: 5 tries, then that code is dead (even the right one)', async ({ playwright, baseURL }) => {
  const { api, email } = await unverifiedUser(playwright, baseURL, 'verify-wrong');
  const code = await lastCode(api, email);
  const messages = [];
  for (let i = 0; i < 4; i += 1) {
    const res = await verify(api, wrongCode(code));
    expect(res.status()).toBe(400);
    messages.push((await res.json()).details[0].message);
  }
  expect(messages).toEqual([
    "That code isn't right. 4 tries left.",
    "That code isn't right. 3 tries left.",
    "That code isn't right. 2 tries left.",
    "That code isn't right. 1 try left.",
  ]);
  expect((await verify(api, wrongCode(code))).status()).toBe(429);
  const blocked = await verify(api, code);
  expect(blocked.status()).toBe(429);
  expect((await blocked.json()).details[0].message).toBe('Too many wrong tries. Ask for a new code.');
  expect((await api.get('/api/jobs')).status()).toBe(403);

  // Bad shapes never count as a try.
  for (const bad of ['12345', '1234567', 'abcdef', '']) expect((await verify(api, bad)).status()).toBe(400);
});

test('a code runs out after 10 minutes', async ({ playwright, baseURL }) => {
  const { api, email, userId } = await unverifiedUser(playwright, baseURL, 'verify-expired');
  const code = await lastCode(api, email);
  await db(`UPDATE "EmailCode" SET "expiresAt" = now() - interval '1 second' WHERE "userId" = $1`, [userId]);
  const res = await verify(api, code);
  expect(res.status()).toBe(400);
  expect((await res.json()).details[0].message).toBe('That code has run out. Ask for a new one.');
});

test('resend: one a minute, five an hour, and only the newest code works', async ({ playwright, baseURL }) => {
  const { api, email, userId } = await unverifiedUser(playwright, baseURL, 'verify-resend');
  const first = await lastCode(api, email);

  // Straight after sign-up: too soon.
  const soon = await api.post('/api/auth/resend-code');
  expect(soon.status()).toBe(429);
  const body = await soon.json();
  expect(body.error).toMatch(/^Wait \d+ seconds before asking for another code\.$/);
  expect(Number(body.details[0].message)).toBeGreaterThan(50);

  // A minute later (moved back in the database): a new code, and the old one stops working.
  const ageCodes = () => db(`UPDATE "EmailCode" SET "createdAt" = "createdAt" - interval '61 seconds' WHERE "userId" = $1`, [userId]);
  await ageCodes();
  expect((await api.post('/api/auth/resend-code')).status()).toBe(204);
  const second = await lastCode(api, email);
  if (second !== first) expect((await verify(api, first)).status()).toBe(400);

  // Five sends in the last hour is the limit.
  for (let i = 0; i < 3; i += 1) {
    await ageCodes();
    expect((await api.post('/api/auth/resend-code')).status()).toBe(204);
  }
  await ageCodes();
  const limited = await api.post('/api/auth/resend-code');
  expect(limited.status()).toBe(429);
  expect((await api.get(`/api/test/emails?to=${encodeURIComponent(email)}`).then((r) => r.json())).emails).toHaveLength(5);

  expect((await verify(api, await lastCode(api, email))).status()).toBe(200);
});

test('verify and resend need a login', async ({ request }) => {
  expect((await request.post('/api/auth/verify-email', { data: { code: '123456' } })).status()).toBe(401);
  expect((await request.post('/api/auth/resend-code')).status()).toBe(401);
});

test('an email held by a never-checked account is freed after a day', async ({ playwright, baseURL, request }) => {
  const { email, userId } = await unverifiedUser(playwright, baseURL, 'verify-held');
  const again = { email, password: PASSWORD, birthMonth: 1, birthYear: 2000 };
  expect((await request.post('/api/auth/register', { data: again })).status()).toBe(409);

  await db(`UPDATE "User" SET "createdAt" = now() - interval '25 hours' WHERE id = $1`, [userId]);
  const res = await request.post('/api/auth/register', { data: again });
  expect(res.status()).toBe(201);
  expect((await res.json()).user.id).not.toBe(userId);
  expect(await db('SELECT id FROM "User" WHERE id = $1', [userId])).toEqual([]);
});

test('a checked account keeps its email for good', async ({ playwright, baseURL, request }) => {
  const { api, email, userId } = await unverifiedUser(playwright, baseURL, 'verify-keep');
  await verify(api, await lastCode(api, email));
  await db(`UPDATE "User" SET "createdAt" = now() - interval '400 days' WHERE id = $1`, [userId]);
  expect((await request.post('/api/auth/register', { data: { email, password: PASSWORD, birthMonth: 1, birthYear: 2000 } })).status()).toBe(409);
});

test('an unchecked account can still delete itself', async ({ playwright, baseURL }) => {
  const { api, userId } = await unverifiedUser(playwright, baseURL, 'verify-delete');
  expect((await api.delete('/api/account', { data: { password: PASSWORD } })).status()).toBe(204);
  expect(await db('SELECT id FROM "EmailCode" WHERE "userId" = $1', [userId])).toEqual([]);
});
