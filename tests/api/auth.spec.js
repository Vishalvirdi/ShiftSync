import { test, expect } from '@playwright/test';
import { newUser, uniqueEmail, PASSWORD } from '../helpers.js';

test('register logs you in; logout logs you out', async ({ playwright, baseURL }) => {
  const { api, email } = await newUser(playwright, baseURL, 'reg');
  const me = await api.get('/api/auth/me');
  expect(me.status()).toBe(200);
  const { user } = await me.json();
  expect(user).toMatchObject({ email, birthMonth: 6, birthYear: 2002, activeJobs: 0 });
  expect(user.passwordHash).toBeUndefined();

  expect((await api.post('/api/auth/logout')).status()).toBe(204);
  expect((await api.get('/api/auth/me')).status()).toBe(401);
});

test('session cookie is httpOnly and sameSite=Lax', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'cookie');
  const { cookies } = await api.storageState();
  const sid = cookies.find((c) => c.name === 'sid');
  expect(sid).toBeTruthy();
  expect(sid.httpOnly).toBe(true);
  expect(sid.sameSite).toBe('Lax');
});

test('login works, and gives a new session id', async ({ playwright, baseURL, request }) => {
  const { api, email } = await newUser(playwright, baseURL, 'login');
  await api.post('/api/auth/logout');

  const res = await request.post('/api/auth/login', { data: { email: email.toUpperCase(), password: PASSWORD } });
  expect(res.status()).toBe(200);
  const before = (await request.storageState()).cookies.find((c) => c.name === 'sid').value;

  await request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  const after = (await request.storageState()).cookies.find((c) => c.name === 'sid').value;
  expect(after).not.toBe(before);
});

test('duplicate email gets 409', async ({ playwright, baseURL, request }) => {
  const { email } = await newUser(playwright, baseURL, 'dup');
  const res = await request.post('/api/auth/register', {
    data: { email, password: PASSWORD, birthMonth: 1, birthYear: 2000 },
  });
  expect(res.status()).toBe(409);
});

test('register rejects bad input with 400', async ({ request }) => {
  const res = await request.post('/api/auth/register', {
    data: { email: 'not-an-email', password: 'short', birthMonth: 13, birthYear: 2020 },
  });
  expect(res.status()).toBe(400);
  const body = await res.json();
  expect(body.details.map((d) => d.path)).toEqual(
    expect.arrayContaining(['email', 'password', 'birthMonth', 'birthYear']),
  );
});

test('the sixth wrong password gets 429', async ({ playwright, baseURL, request }) => {
  const { email } = await newUser(playwright, baseURL, 'brute');
  for (let i = 1; i <= 5; i++) {
    const res = await request.post('/api/auth/login', { data: { email, password: `wrong-${i}` } });
    expect(res.status(), `attempt ${i}`).toBe(401);
  }
  const sixth = await request.post('/api/auth/login', { data: { email, password: 'wrong-6' } });
  expect(sixth.status()).toBe(429);
  // Even the right password is blocked now.
  const right = await request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(right.status()).toBe(429);
});

test('unknown email and wrong password give the same answer', async ({ request }) => {
  const res = await request.post('/api/auth/login', { data: { email: uniqueEmail('ghost'), password: 'whatever' } });
  expect(res.status()).toBe(401);
  expect(await res.json()).toEqual({ error: 'Email or password is wrong' });
});

test('change requests from another site are blocked', async ({ playwright, baseURL }) => {
  const evil = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: 'https://evil.example' } });
  const res = await evil.post('/api/auth/register', {
    data: { email: uniqueEmail('evil'), password: PASSWORD, birthMonth: 1, birthYear: 2000 },
  });
  expect(res.status()).toBe(403);
});

test('change requests must be JSON', async ({ request }) => {
  const res = await request.post('/api/auth/login', { form: { email: 'a@b.c', password: 'x' } });
  expect(res.status()).toBe(415);
});
