import { test, expect } from '@playwright/test';
import { loginPage, cafeRosa } from '../helpers.js';
import { payslipPdf, ROSA_PAYSLIP } from '../payslipFiles.js';

async function setup(page, tag) {
  await loginPage(page, tag);
  const job = (await (await page.request.post('/api/jobs', { data: { ...cafeRosa, initialRatePence: 1271 } })).json()).job;
  return job;
}

test('upload a payslip, check it, confirm it, and see the 2-hour shortfall', async ({ page }) => {
  const job = await setup(page, 'ui-slip');
  for (const date of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) {
    await page.request.post('/api/shifts', { data: { jobId: job.id, date, start: '09:00', end: '17:00' } });
  }

  await page.goto('/payslips');
  await page.getByRole('combobox', { name: 'Tax year' }).selectOption({ label: 'All tax years' });
  await expect(page.getByRole('heading', { name: 'No payslips yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Upload payslip' }).click();

  await page.getByLabel(/Payslip \(PDF/).setInputFiles({ name: 'rosa-13-nov.pdf', mimeType: 'application/pdf', buffer: await payslipPdf(ROSA_PAYSLIP) });
  await page.getByRole('button', { name: 'Upload and read' }).click();

  // Review screen: figures read, with where they came from.
  await expect(page.getByText('Needs checking')).toBeVisible();
  await expect(page.getByLabel('Gross pay (£)')).toHaveValue('381.30');
  await expect(page.getByLabel('Net pay (£)')).toHaveValue('369.86');
  await expect(page.getByLabel('Hours paid')).toHaveValue('30');
  await expect(page.getByText('On payslip: “Gross pay: £381.30”')).toBeVisible();
  await expect(page.getByTestId('adds-up')).toContainText('equals net pay');
  await expect(page.getByTestId('shift-comparison')).toContainText('Logged 32 h / £406.72. Paid 30 h / £381.30. Difference 2 h / £25.42.');

  await page.getByRole('button', { name: 'Confirm figures' }).click();
  await expect(page.getByText('2 h short')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download' })).toHaveAttribute('href', /\/api\/payslips\/.+\/file$/);

  await page.getByRole('link', { name: 'Back' }).click();
  await page.getByRole('combobox', { name: 'Tax year' }).selectOption({ label: 'Tax year 2026/27' });
  await expect(page.getByText('2 h short').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('£381.30').filter({ visible: true }).first()).toBeVisible();
});

test("a payslip that doesn't add up is flagged until the figure is fixed", async ({ page }) => {
  await setup(page, 'ui-slip-bad');
  await page.goto('/payslips/upload');
  const lines = ROSA_PAYSLIP.map((l) => (l.startsWith('Net pay') ? 'Net pay: £370.00' : l));
  await page.getByLabel(/Payslip \(PDF/).setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: await payslipPdf(lines) });
  await page.getByRole('button', { name: 'Upload and read' }).click();

  const check = page.getByTestId('adds-up');
  await expect(check).toContainText("These figures don't add up");
  await expect(check).toContainText('(£0.14 out)');
  await page.getByLabel('Net pay (£)').fill('369.86');
  await expect(check).toContainText('equals net pay');
});

test('a file that is not a payslip type is refused', async ({ page }) => {
  await setup(page, 'ui-slip-type');
  await page.goto('/payslips/upload');
  await page.getByLabel(/Payslip \(PDF/).setInputFiles({ name: 'payslip.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not really a pdf') });
  await page.getByRole('button', { name: 'Upload and read' }).click();
  await expect(page.getByText("We couldn't read this payslip")).toBeVisible();
  await expect(page.getByText('Upload a PDF, JPEG or PNG')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Upload and read' })).toBeVisible();
});
