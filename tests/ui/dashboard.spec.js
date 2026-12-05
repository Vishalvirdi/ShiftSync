import { test, expect } from '@playwright/test';
import { loginPage } from '../helpers.js';

// The browser thinks it's Sat 5 Dec 2026, so "today" and "so far" are fixed.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
});

async function seed(page, tag) {
  await loginPage(page, tag);
  const post = async (url, data) => (await (await page.request.post(url, { data })).json());
  const { job: rosa } = await post('/api/jobs', {
    employer: 'Café Rosa', title: 'Barista', startDate: '2025-09-01', payFrequency: 'WEEKLY', paydayRule: 'FRI', arrearsPeriods: 1, initialRatePence: 1271,
  });
  const { job: fresh } = await post('/api/jobs', {
    employer: 'FreshMart', title: 'Shop assistant', startDate: '2025-09-01', payFrequency: 'MONTHLY', paydayRule: 'LAST_FRI', taxCode: 'BR', initialRatePence: 1285,
  });
  const add = (jobId, date, start, end, breakMins = 0) => post('/api/shifts', { jobId, date, start, end, breakMins });
  await add(rosa.id, '2026-12-01', '10:00', '17:30', 30);
  await add(rosa.id, '2026-12-03', '08:00', '13:30');
  await add(fresh.id, '2026-12-02', '13:00', '19:30', 30);
  await add(fresh.id, '2026-11-20', '09:00', '17:00');
  await add(rosa.id, '2026-12-10', '09:00', '15:00');
  return { rosa, fresh };
}

test('dashboard totals match the logged shifts', async ({ page }) => {
  await seed(page, 'ui-dash');
  await page.goto('/');

  await expect(page.getByText('December so far')).toBeVisible();
  await expect(page.getByTestId('period-gross')).toHaveText('£235.98 gross');
  await expect(page.getByTestId('period-hours')).toHaveText('18.5 h logged across 2 jobs');
  await expect(page.getByTestId('period-takehome')).toHaveText('about £220.56 take-home (estimate)');

  const paydays = page.getByTestId('payday');
  await expect(paydays.first()).toContainText('Fri 11 Dec · Café Rosa');
  await expect(paydays.first()).toContainText('about £158.88 gross');

  await expect(page.getByRole('region', { name: 'Coming up' })).toContainText('Thu 10 Dec · Café Rosa');
  await expect(page.getByTestId('taxyear-gross')).toHaveText('£338.78 gross');

  // Chart is drawn, with a legend for both jobs and a table for screen readers.
  const chart = page.getByRole('region', { name: 'Hours per week' });
  await expect(chart.getByRole('list', { name: 'Legend' })).toContainText('Café Rosa');
  await expect(chart.locator('.recharts-bar-rectangle').first()).toBeAttached();
  await expect(page.getByRole('table', { name: 'Hours per week by job' })).toContainText('12.5 h');
});

test('switching between week, month and tax year', async ({ page }) => {
  await seed(page, 'ui-period');
  await page.goto('/');
  const periods = page.getByRole('radiogroup', { name: 'Period' });

  await periods.getByRole('radio', { name: 'Week' }).click();
  await expect(page.getByText('This week so far')).toBeVisible();
  await expect(page.getByTestId('period-gross')).toHaveText('£235.98 gross');

  await periods.getByRole('radio', { name: 'Tax year' }).click();
  await expect(page.getByText('2026/27 so far', { exact: true })).toBeVisible();
  await expect(page.getByTestId('period-gross')).toHaveText('£338.78 gross');
  await expect(page).toHaveURL(/period=taxyear/);
});

test('a rate under the minimum wage shows a warning', async ({ page }) => {
  await loginPage(page, 'ui-minwage');
  const { job } = await (await page.request.post('/api/jobs', {
    data: { employer: 'Cheap Co', title: 'Porter', startDate: '2026-06-01', payFrequency: 'WEEKLY', initialRatePence: 1200 },
  })).json();
  await page.request.post('/api/shifts', { data: { jobId: job.id, date: '2026-12-01', start: '09:00', end: '17:00' } });
  await page.goto('/');
  await expect(page.getByRole('note', { name: 'Minimum wage warning' })).toContainText(
    'Cheap Co pays £12.00/h, below the £12.71 legal minimum for age 24',
  );
});

test('week start setting changes the Shifts week', async ({ page }) => {
  await loginPage(page, 'ui-weekstart');
  await page.goto('/more');
  await page.getByLabel('Week starts on').selectOption('Sunday');
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.goto('/shifts');
  await expect(page.getByTestId('week-range')).toHaveText('29 Nov – 5 Dec');
});
