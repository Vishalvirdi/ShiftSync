import { test, expect } from '@playwright/test';
import { loginPage, cafeRosa } from '../helpers.js';
import { payslipPdf, pdfUpload, ROSA_PAYSLIP } from '../payslipFiles.js';

test('track a pension: reminder, pot value, totals and chart data', async ({ page }) => {
  await loginPage(page, 'ui-pension');
  const job = (await (await page.request.post('/api/jobs', {
    data: { ...cafeRosa, initialRatePence: 1271, pensionMethod: 'RELIEF_AT_SOURCE', pensionPercentBp: 300 },
  })).json()).job;
  const up = await page.request.post('/api/payslips', { multipart: { jobId: job.id, file: pdfUpload(await payslipPdf(ROSA_PAYSLIP)) } });
  await page.request.post(`/api/payslips/${(await up.json()).payslip.id}/confirm`);

  await page.goto('/more');
  await page.getByRole('link', { name: /Paid in from payslips/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pension' })).toBeVisible();
  await page.getByRole('button', { name: 'Start tracking' }).click();

  await expect(page.getByRole('note', { name: 'Pot value reminder' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Nest' })).toHaveAttribute('href', 'https://www.nestpensions.org.uk');
  const totals = page.getByTestId('pension-totals');
  await expect(totals).toContainText('£11.44'); // you
  await expect(totals).toContainText('£21.16'); // you + employer £6.86 + relief £2.86

  await page.goto('/');
  await expect(page.getByRole('note', { name: 'Pension reminder' })).toContainText('Time to update your Nest pot value');
  await page.getByRole('link', { name: 'Update' }).click();

  await page.getByLabel('Pot value (£)').fill('25.00');
  await page.getByRole('button', { name: 'Add pot value' }).click();
  await expect(page.getByRole('note', { name: 'Pot value reminder' })).toBeHidden();
  await expect(totals).toContainText('£25.00');
  await expect(totals).toContainText('+£3.84'); // growth
  await expect(page.getByRole('region', { name: 'Pot values' })).toContainText('£25.00');
  // The chart's data table (for screen readers) has this month's pot value.
  await expect(page.locator('table:has(caption:text("Pension paid in and pot value")) tbody tr').last()).toContainText('£25.00');
});
