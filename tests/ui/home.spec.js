import { test, expect } from '@playwright/test';
import { loginPage } from '../helpers.js';

test('logged out, you land on the login page', async ({ page }) => {
  await page.goto('/jobs');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
});

test('home page shows the empty state for a new account', async ({ page }) => {
  await loginPage(page);
  await page.goto('/');
  await expect(page).toHaveTitle('ShiftSync');
  await expect(page.getByRole('heading', { name: 'No shifts logged yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add your first shift' })).toBeVisible();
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

test('mobile: + Shift button sits above the tab bar, not on it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile layout only');
  await loginPage(page);
  await page.goto('/');
  const fab = await page.getByRole('button', { name: 'Add shift' }).boundingBox();
  const tabs = await page.getByRole('navigation', { name: 'Main' }).filter({ visible: true }).boundingBox();
  const viewport = page.viewportSize();
  expect(fab.y + fab.height).toBeLessThanOrEqual(tabs.y - 8); // at least 8px gap
  expect(fab.x + fab.width).toBeLessThanOrEqual(viewport.width); // fully on screen
});

test('switching tabs shows the progress bar', async ({ page }) => {
  await loginPage(page);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });
  await nav.getByRole('link', { name: 'Jobs' }).click();
  await expect(page.locator('.animate-route-progress')).toBeAttached();
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
});
