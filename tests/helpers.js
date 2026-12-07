import { expect } from '@playwright/test';

export const PASSWORD = 'correct-horse-battery';

export function uniqueEmail(tag = 'user') {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.shiftsync.dev`;
}

// The newest sign-up code emailed to an address (EMAIL_MODE=fake keeps emails in memory).
export async function lastCode(request, email) {
  const { emails } = await (await request.get(`/api/test/emails?to=${encodeURIComponent(email)}`)).json();
  const code = emails.at(-1)?.subject.match(/^(\d{6}) /)?.[1];
  expect(code, `no code emailed to ${email}`).toBeTruthy();
  return code;
}

// Type in the emailed code, as a new user does.
export async function verifyEmail(request, email) {
  const res = await request.post('/api/auth/verify-email', { data: { code: await lastCode(request, email) } });
  expect(res.status(), await res.text()).toBe(200);
}

// A fresh API client with its own cookie jar, already registered and logged in.
export async function newUser(playwright, baseURL, tag) {
  const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  const email = uniqueEmail(tag);
  const res = await api.post('/api/auth/register', {
    data: { email, password: PASSWORD, birthMonth: 6, birthYear: 2002 },
  });
  expect(res.status(), await res.text()).toBe(201);
  await verifyEmail(api, email);
  return { api, email };
}

export const cafeRosa = {
  employer: 'Café Rosa',
  title: 'Barista',
  startDate: '2025-09-01',
  payFrequency: 'WEEKLY',
  paydayRule: 'FRI',
  arrearsPeriods: 1,
  initialRatePence: 1221,
};

export const freshMart = {
  employer: 'FreshMart',
  title: 'Shop assistant',
  startDate: '2025-09-15',
  payFrequency: 'MONTHLY',
  paydayRule: 'LAST_FRI',
  initialRatePence: 1285,
};

export async function createJob(api, job = cafeRosa) {
  const res = await api.post('/api/jobs', { data: job });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).job;
}

// Register through the API inside the browser's context, so the page is logged in.
export async function loginPage(page, tag = 'ui') {
  const email = uniqueEmail(tag);
  const res = await page.request.post('/api/auth/register', {
    data: { email, password: PASSWORD, birthMonth: 6, birthYear: 2002 },
  });
  expect(res.status(), await res.text()).toBe(201);
  await verifyEmail(page.request, email);
  return email;
}
