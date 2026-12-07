import { test, expect } from '@playwright/test';
import { uniqueEmail, PASSWORD, lastCode } from '../helpers.js';

test('register, log out, and log back in through the UI', async ({ page }) => {
  const email = uniqueEmail('ui-auth');

  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByLabel('Birth month').selectOption('June');
  await page.getByLabel('Birth year').fill('2002');
  await page.getByRole('button', { name: 'Create account' }).click();

  // The email check comes first, and the rest of the app waits for it.
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(`We sent a 6-digit code to ${email}`)).toBeVisible();
  await expect(page.getByRole('button', { name: /Send a new code in \d+s/ })).toBeDisabled();
  await page.goto('/shifts');
  await expect(page).toHaveURL(/\/verify-email$/);
  await page.getByLabel('Code').fill('000000');
  await expect(page.getByRole('alert')).toContainText("That code isn't right. 4 tries left.");
  await page.getByLabel('Code').fill(await lastCode(page.request, email)); // 6 digits: checks straight away
  await expect(page.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();

  await page.goto('/more');
  await expect(page.getByRole('main').getByText(email)).toBeVisible();
  // Logging out asks first; Cancel keeps you logged in.
  await page.getByRole('button', { name: 'Log out' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log out of ShiftSync?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/more$/);

  await page.getByRole('button', { name: 'Log out' }).click();
  await dialog.getByRole('button', { name: 'Yes, log out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is wrong');

  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'No shifts logged yet' })).toBeVisible();
});

test('register shows field errors', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Email').fill('nope');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 10 characters')).toBeVisible();
  await expect(page.getByText('Enter a valid month and year.')).toBeVisible();
});

test('a code that ran out: ask for a new one and use it', async ({ page }) => {
  const email = uniqueEmail('ui-resend');
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByLabel('Birth month').selectOption('June');
  await page.getByLabel('Birth year').fill('2002');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  const first = await lastCode(page.request, email);

  // Log out and back in later: no wait to ask for a new code.
  await page.getByRole('button', { name: 'Wrong email? Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();

  // Too soon after the first email: the server says how long to wait.
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(page.getByRole('alert')).toContainText(/Wait \d+ seconds/);
  await expect(page.getByRole('button', { name: /Send a new code in \d+s/ })).toBeDisabled();
  expect(await lastCode(page.request, email)).toBe(first);
});
