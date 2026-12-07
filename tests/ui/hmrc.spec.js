import { test, expect } from '@playwright/test';
import { loginPage, cafeRosa } from '../helpers.js';

test('connect HMRC, import a tax year, compare, disconnect', async ({ page }) => {
  await loginPage(page, 'ui-hmrc');
  await page.request.post('/api/jobs', { data: cafeRosa });

  await page.goto('/more');
  await page.getByRole('link', { name: /HMRC's pay figures/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tax year check' })).toBeVisible();
  await expect(page.getByTestId('hmrc-status')).toHaveText('Not connected');

  await page.getByRole('button', { name: 'Connect HMRC' }).click();
  await expect(page).toHaveURL(/\/tax-check\?hmrc=connected$/);
  await expect(page.getByText('Connected to HMRC. Now import a tax year.')).toBeVisible();
  await expect(page.getByTestId('hmrc-status')).toContainText('Connected on');

  await page.getByLabel('Tax year', { exact: true }).selectOption({ label: '2025/26' });
  await page.getByLabel('Self Assessment UTR').fill('1234567890');
  await page.getByRole('button', { name: 'Import from HMRC' }).click();
  const rows = page.getByTestId('hmrc-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Cafe Rosa Ltd');
  await expect(rows.nth(0)).toContainText('£762.60');
  await expect(rows.nth(0)).toContainText('£762.60 more on HMRC'); // no payslips uploaded yet
  await expect(page.getByLabel('Job for Cafe Rosa Ltd')).toHaveValue(/.+/); // matched to Café Rosa by name
  await expect(page.getByTestId('hmrc-total')).toHaveText('£2,048.60');
  await expect(page.getByLabel('Self Assessment UTR')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByText('Saved (ends 890)')).toBeVisible();

  await page.getByRole('button', { name: 'Disconnect HMRC' }).click();
  await page.getByRole('dialog', { name: 'Disconnect HMRC?' }).getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByTestId('hmrc-status')).toHaveText('Not connected');
  await expect(page.getByText(/Nothing imported from HMRC/)).toBeVisible();
});

test('a stale sign-in is rejected with a clear message', async ({ page }) => {
  await loginPage(page, 'ui-hmrc-state');
  await page.goto('/api/hmrc/callback?code=fake-code-x&state=forged');
  await expect(page).toHaveURL(/\/tax-check\?hmrc=bad_state$/);
  await expect(page.getByRole('alert')).toContainText('rejected');
  await expect(page.getByTestId('hmrc-status')).toHaveText('Not connected');
});
