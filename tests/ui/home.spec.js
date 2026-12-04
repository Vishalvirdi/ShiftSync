import { test, expect } from '@playwright/test';
import { loginPage } from '../helpers.js';

test('logged out, you land on the login page', async ({ page }) => {
  await page.goto('/jobs');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
});

test('home page renders the empty state and reaches the API', async ({ page }) => {
  await loginPage(page);
  await page.goto('/');
  await expect(page).toHaveTitle('ShiftSync');
  await expect(page.getByRole('heading', { name: 'No shifts logged yet' })).toBeVisible();
  await expect(page.getByTestId('api-status')).toHaveText('API: ok');
});

test('navigation reaches every section, and deep links work', async ({ page }) => {
  await loginPage(page);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });
  for (const name of ['Shifts', 'Payslips', 'Jobs', 'More']) {
    await nav.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  }
  await page.goto('/payslips'); // SPA fallback on a fresh load
  await expect(page.getByRole('heading', { level: 1, name: 'Payslips' })).toBeVisible();
});

test('app is installable: manifest and service worker', async ({ page, request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBeTruthy();
  const manifest = await res.json();
  expect(manifest.name).toBe('ShiftSync');
  expect(manifest.display).toBe('standalone');
  const sizes = manifest.icons.map((i) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));

  await page.goto('/login');
  const swReady = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return !!reg.active;
  });
  expect(swReady).toBe(true);
});
