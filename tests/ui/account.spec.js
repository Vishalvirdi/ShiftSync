import { test, expect } from '@playwright/test';
import { loginPage, cafeRosa, PASSWORD } from '../helpers.js';

test('download everything from More', async ({ page }) => {
  await loginPage(page, 'ui-export');
  await page.request.post('/api/jobs', { data: cafeRosa });
  await page.goto('/more');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download everything' }).click();
  expect((await download).suggestedFilename()).toMatch(/^shiftsync-export-\d{4}-\d{2}-\d{2}\.zip$/);
});

test('delete account: wrong password is refused, the right one deletes it', async ({ page }) => {
  const email = await loginPage(page, 'ui-delete');
  await page.goto('/more');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await expect(dialog).toContainText("It can't be undone");

  await dialog.getByLabel('Your password').fill('not-my-password');
  await dialog.getByRole('button', { name: 'Delete everything' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('That password is wrong');

  await dialog.getByLabel('Your password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page).toHaveURL(/\/login\?deleted=1$/);
  await expect(page.getByText('Your account and everything in it have been deleted.')).toBeVisible();

  // The account is gone: logging in fails.
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Email or password is wrong')).toBeVisible();
});
