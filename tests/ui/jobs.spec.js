import { test, expect } from '@playwright/test';
import { loginPage } from '../helpers.js';

test('add a job, change its pay rate, and see both rates', async ({ page }) => {
  await loginPage(page, 'ui-jobs');
  await page.goto('/jobs');
  await expect(page.getByRole('heading', { name: 'No jobs yet' })).toBeVisible();

  await page.getByRole('link', { name: 'Add job' }).first().click();
  await page.getByLabel('Employer').fill('Café Rosa');
  await page.getByLabel('Job title').fill('Barista');
  await page.getByLabel('Start date').fill('2025-09-01');
  await page.getByLabel('Hourly rate (£)').fill('12.21');
  await page.getByLabel('Payday').selectOption({ label: 'Every Friday' });
  await page.getByLabel('Paid how many periods behind?').selectOption('1');
  await page.getByRole('button', { name: 'Save job' }).click();

  // Job detail, Pay rates tab
  await expect(page.getByRole('heading', { level: 1, name: 'Café Rosa' })).toBeVisible();
  await expect(page.getByText('Weekly (1 week behind)')).toBeVisible();
  const history = page.getByRole('list', { name: 'Rate history' });
  await expect(history.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Change rate from date…' }).click();
  await page.getByLabel('New rate (£/h)').fill('12.71');
  await page.getByLabel('From').fill('2026-04-01');
  await page.getByRole('button', { name: 'Save rate' }).click();

  await expect(history.getByRole('listitem')).toHaveCount(2);
  await expect(history.getByRole('listitem').nth(0)).toContainText('£12.71 from 1 Apr 2026');
  await expect(history.getByRole('listitem').nth(0)).toContainText('Active');
  await expect(history.getByRole('listitem').nth(1)).toContainText('£12.21 from 1 Sept 2025');
  await expect(history.getByRole('listitem').nth(1)).toContainText('Starting rate');

  // Back on the list, the card shows the new rate.
  await page.goto('/jobs');
  const card = page.getByRole('article', { name: 'Café Rosa' });
  await expect(card).toContainText('£12.71/h');
  await expect(card).toContainText('Barista · Since Sept 2025');
});

test('a rate that is not money shows an error', async ({ page }) => {
  await loginPage(page, 'ui-badrate');
  await page.goto('/jobs/new');
  await page.getByLabel('Employer').fill('FreshMart');
  await page.getByLabel('Job title').fill('Shop assistant');
  await page.getByLabel('Hourly rate (£)').fill('twelve');
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(page.getByText('Enter a rate like 12.71')).toBeVisible();
});

test('ending a job moves it to Past jobs', async ({ page }) => {
  await loginPage(page, 'ui-past');
  await page.request.post('/api/jobs', {
    data: { employer: 'Kingsway Cinema', title: 'Usher', startDate: '2024-03-01', endDate: '2025-08-31', payFrequency: 'WEEKLY', initialRatePence: 1150 },
  });
  await page.goto('/jobs');
  await expect(page.getByRole('heading', { name: 'Past jobs' })).toBeVisible();
  await expect(page.getByText('Kingsway Cinema – Usher')).toBeVisible();
  await expect(page.getByText('Mar 2024 – Aug 2025')).toBeVisible();
});
