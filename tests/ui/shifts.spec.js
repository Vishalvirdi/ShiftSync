import { test, expect } from '@playwright/test';
import { loginPage } from '../helpers.js';

const WEEK = '2026-11-30'; // Mon 30 Nov – Sun 6 Dec 2026

async function withJobs(page, tag) {
  await loginPage(page, tag);
  const mk = async (data) => (await (await page.request.post('/api/jobs', { data })).json()).job;
  const rosa = await mk({ employer: 'Café Rosa', title: 'Barista', startDate: '2025-09-01', payFrequency: 'WEEKLY', initialRatePence: 1271 });
  const fresh = await mk({ employer: 'FreshMart', title: 'Shop assistant', startDate: '2025-09-01', payFrequency: 'MONTHLY', initialRatePence: 1285 });
  return { rosa, fresh };
}

const sheet = (page) => page.getByRole('dialog', { name: /shift/ });

test('add a shift and see its hours and pay', async ({ page }) => {
  await withJobs(page, 'ui-shift');
  await page.goto(`/shifts?week=${WEEK}`);
  await expect(page.getByTestId('week-range')).toHaveText('30 Nov – 6 Dec');
  await expect(page.getByRole('heading', { name: 'No shifts this week' })).toBeVisible();

  await page.getByRole('main').getByRole('button', { name: 'Add shift' }).click();
  const s = sheet(page);
  await expect(s.getByRole('heading', { name: 'Add shift' })).toBeVisible();
  await expect(s.getByRole('radio', { name: 'Café Rosa' })).toHaveAttribute('aria-checked', 'true'); // first job is picked
  await s.getByRole('radio', { name: 'Café Rosa' }).click();

  await s.getByLabel('Date').fill('2026-12-01');
  await s.getByLabel('Start time').fill('10:00');
  await s.getByLabel('End time').fill('17:30');
  for (let i = 0; i < 6; i++) await s.getByRole('button', { name: 'More break' }).click();
  await expect(s.getByTestId('break-value')).toHaveText('30 min');
  await expect(s.getByTestId('estimate')).toHaveText('7 h · £88.97');
  await s.getByRole('button', { name: 'Save shift' }).click();
  await expect(s).toBeHidden();

  const day = page.getByRole('region', { name: 'Tue 1 Dec' });
  await expect(day).toContainText('Café Rosa');
  await expect(day).toContainText('10:00–17:30 · 30 min break');
  await expect(day).toContainText('7 h');
  await expect(day).toContainText('£88.97');
  await expect(page.getByTestId('week-total')).toHaveText('7 h · £88.97');
});

test('night shift: hint, estimate, and the moon on the card', async ({ page }) => {
  await withJobs(page, 'ui-night');
  await page.goto(`/shifts?week=${WEEK}`);
  await page.getByRole('main').getByRole('button', { name: 'Add shift' }).click();
  const s = sheet(page);

  await s.getByRole('radio', { name: 'FreshMart' }).click();
  await s.getByLabel('Date').fill('2026-12-05');
  await s.getByLabel('Start time').fill('22:00');
  await s.getByLabel('End time').fill('06:00');
  await expect(s.getByText('Night shift — ends next day')).toBeVisible();
  for (let i = 0; i < 6; i++) await s.getByRole('button', { name: 'More break' }).click();
  await s.getByLabel('Notes (optional)').fill('Overnight stock replenishment');
  await expect(s.getByTestId('estimate')).toHaveText('7.5 h · £96.38');
  await s.getByRole('button', { name: 'Save shift' }).click();

  const card = page.getByRole('button', { name: 'FreshMart 22:00 to 06:00' });
  await expect(card).toContainText('7.5 h');
  await expect(card.getByLabel('Night shift')).toBeVisible();
});

test('a 0-minute shift shows the problem in the estimate', async ({ page }) => {
  await withJobs(page, 'ui-zero');
  await page.goto(`/shifts?week=${WEEK}`);
  await page.getByRole('main').getByRole('button', { name: 'Add shift' }).click();
  const s = sheet(page);
  await s.getByLabel('Date').fill('2026-12-01');
  await s.getByLabel('Start time').fill('09:00');
  await s.getByLabel('End time').fill('09:00');
  await expect(s.getByTestId('estimate')).toContainText('starts and ends at the same time');
});

test('edit a shift, then delete it', async ({ page }) => {
  const { rosa } = await withJobs(page, 'ui-edit');
  await page.request.post('/api/shifts', { data: { jobId: rosa.id, date: '2026-12-02', start: '09:00', end: '13:00' } });
  await page.goto(`/shifts?week=${WEEK}`);

  await page.getByRole('button', { name: 'Café Rosa 09:00 to 13:00' }).click();
  const s = sheet(page);
  await expect(s.getByRole('heading', { name: 'Edit shift' })).toBeVisible();
  await s.getByLabel('End time').fill('15:00');
  await expect(s.getByTestId('estimate')).toHaveText('6 h · £76.26');
  await s.getByRole('button', { name: 'Save shift' }).click();
  await expect(page.getByTestId('week-total')).toHaveText('6 h · £76.26');

  await page.getByRole('button', { name: 'Café Rosa 09:00 to 15:00' }).click();
  await s.getByRole('button', { name: 'Delete shift' }).click();
  await page.getByRole('dialog', { name: 'Delete this shift?' }).getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.getByRole('heading', { name: 'No shifts this week' })).toBeVisible();
});

test('copy last week into this week', async ({ page }) => {
  const { rosa, fresh } = await withJobs(page, 'ui-copy');
  await page.request.post('/api/shifts', { data: { jobId: rosa.id, date: '2026-11-23', start: '08:00', end: '13:30' } });
  await page.request.post('/api/shifts', { data: { jobId: fresh.id, date: '2026-11-27', start: '14:00', end: '20:30', breakMins: 30 } });
  await page.goto(`/shifts?week=${WEEK}`);

  await page.getByRole('button', { name: 'Copy last week' }).click();
  await page.getByRole('dialog', { name: "Copy last week's shifts?" }).getByRole('button', { name: 'Copy shifts' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toHaveText('Copied 2 shifts.');
  await expect(page.getByRole('region', { name: 'Mon 30 Nov' })).toContainText('08:00–13:30');
  await expect(page.getByRole('region', { name: 'Fri 4 Dec' })).toContainText('14:00–20:30 · 30 min break');
  // 5.5 h x £12.71 = £69.905 -> £69.91, plus 6 h x £12.85 = £77.10
  await expect(page.getByTestId('week-total')).toHaveText('11.5 h · £147.01');
});

test('week picker moves between weeks', async ({ page }) => {
  await withJobs(page, 'ui-weeks');
  await page.goto(`/shifts?week=${WEEK}`);
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByTestId('week-range')).toHaveText('7–13 Dec');
  await page.getByRole('button', { name: 'Previous week' }).click();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByTestId('week-range')).toHaveText('23–29 Nov');
});

test('the add-shift form remembers your usual times for a job', async ({ page }) => {
  const { fresh } = await withJobs(page, 'ui-usual');
  await page.request.post('/api/shifts', { data: { jobId: fresh.id, date: '2026-11-20', start: '14:00', end: '20:30', breakMins: 30 } });
  await page.goto(`/shifts?week=${WEEK}`);
  await page.getByRole('main').getByRole('button', { name: 'Add shift' }).click();
  const s = sheet(page);
  await s.getByRole('radio', { name: 'FreshMart' }).click();
  await expect(s.getByLabel('Start time')).toHaveValue('14:00');
  await expect(s.getByLabel('End time')).toHaveValue('20:30');
  await expect(s.getByTestId('break-value')).toHaveText('30 min');
});

test('without a job, the sheet asks you to add one first', async ({ page }) => {
  await loginPage(page, 'ui-nojob');
  await page.goto('/');
  await page.getByRole('button', { name: 'Add your first shift' }).click();
  await expect(sheet(page).getByText('Add a job first')).toBeVisible();
  await sheet(page).getByRole('link', { name: 'Add a job' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Add job' })).toBeVisible();
});
