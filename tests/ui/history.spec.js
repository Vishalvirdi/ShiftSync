import { test, expect } from '@playwright/test';
import { loginPage, cafeRosa } from '../helpers.js';

test('end a job: it moves to Past jobs with its totals', async ({ page }) => {
  await loginPage(page, 'ui-endjob');
  const job = (await (await page.request.post('/api/jobs', { data: cafeRosa })).json()).job;
  await page.request.post('/api/shifts', { data: { jobId: job.id, date: '2025-10-06', start: '09:00', end: '17:00' } });

  await page.goto(`/jobs/${job.id}`);
  await page.getByRole('tab', { name: 'Details' }).click();
  const totals = page.getByTestId('job-detail-totals');
  await expect(totals).toContainText('8 h');
  await expect(totals).toContainText('£98');
  await expect(totals).toContainText('£12.21/h');

  await page.getByRole('button', { name: 'End job' }).click();
  const dialog = page.getByRole('dialog', { name: 'End your job at Café Rosa?' });
  await dialog.getByLabel('Last day').fill('2025-10-31');
  await dialog.getByRole('button', { name: 'End job' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Reopen job' })).toBeVisible();
  await expect(totals).toContainText('8 h');

  await page.goto('/jobs');
  const past = page.getByRole('heading', { name: 'Past jobs' }).locator('..');
  await expect(past).toContainText('Café Rosa – Barista');
  await expect(past.getByTestId('job-totals')).toHaveText('8 h · £98 earned · avg £12.21/h');
});

test('get a private calendar link from More', async ({ page }) => {
  await loginPage(page, 'ui-ics');
  await page.goto('/more');
  await expect(page.getByTestId('calendar-status')).toHaveText('No link yet.');
  await page.getByRole('button', { name: 'Get calendar link' }).click();
  const link = page.getByLabel(/Your link/);
  await expect(link).toHaveValue(/\/ics\/[A-Za-z0-9_-]{43}\.ics$/);
  const first = await link.inputValue();

  await page.getByRole('button', { name: 'Get a new link' }).click();
  await page.getByRole('dialog', { name: 'Get a new calendar link?' }).getByRole('button', { name: 'Get new link' }).click();
  await expect(link).not.toHaveValue(first);
  expect((await page.request.get(new URL(first).pathname)).status()).toBe(404);
});
