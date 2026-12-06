import { test, expect } from '@playwright/test';
import { loginPage, cafeRosa } from '../helpers.js';

// Alarms ring in the phone's local time; the fake clock below is London time (GMT in December).
test.use({ timezoneId: 'Europe/London' });

async function setup(page, tag, tasks = []) {
  await loginPage(page, tag);
  const job = (await (await page.request.post('/api/jobs', { data: cafeRosa })).json()).job;
  for (const t of tasks) await page.request.post('/api/tasks', { data: { jobId: job.id, ...t } });
  return job;
}

test('the alert appears at 10:30; Snooze brings it back at 10:32; Done stops it', async ({ page }) => {
  await setup(page, 'ui-alarm', [{ label: 'Turn on the pan', atMins: 630 }]);
  await page.clock.install({ time: new Date('2026-12-07T10:00:00Z') });
  await page.goto('/shift-mode');
  await expect(page.getByRole('list', { name: 'Task alarms' })).toContainText('Turn on the pan10:30');
  await page.getByRole('button', { name: 'Start shift' }).click();

  await expect(page.getByTestId('shift-clock')).toHaveText(/^10:00:0\d$/);
  await expect(page.getByRole('region', { name: 'Next task' })).toContainText('10:30 · Turn on the pan');
  const alarm = page.getByRole('alertdialog', { name: 'Task alarm' });
  await expect(alarm).toBeHidden();

  await page.clock.fastForward('30:00');
  await expect(alarm).toBeVisible();
  await expect(alarm).toContainText('10:30');
  await expect(alarm).toContainText('Turn on the pan');

  await alarm.getByRole('button', { name: 'Snooze 2 min' }).click();
  await expect(alarm).toBeHidden();
  await expect(page.getByRole('region', { name: 'Next task' })).toContainText('10:32 · Turn on the pan');
  await page.clock.fastForward('01:50');
  await expect(alarm).toBeHidden();
  await page.clock.fastForward('00:15');
  await expect(alarm).toBeVisible();

  await alarm.getByRole('button', { name: 'Done' }).click();
  await expect(alarm).toBeHidden();
  await page.clock.fastForward('10:00');
  await expect(alarm).toBeHidden();
  await expect(page.getByRole('region', { name: 'Next task' })).toContainText('No more task alarms');
});

test('ending the shift creates the right shift record', async ({ page }) => {
  const job = await setup(page, 'ui-endshift');
  await page.clock.install({ time: new Date('2026-12-07T09:00:00Z') });
  await page.goto('/');
  await page.getByRole('link', { name: 'Shift mode' }).click();
  await page.getByRole('button', { name: 'Start shift' }).click();
  await expect(page.getByText('On shift')).toBeVisible();

  // A reload mid-shift keeps it running.
  await page.reload();
  await expect(page.getByText('Started 09:00')).toBeVisible();

  await page.clock.fastForward('08:00:00');
  await expect(page.getByTestId('shift-clock')).toHaveText(/^17:00:0\d$/);
  await page.getByRole('button', { name: 'End shift' }).click();
  const dialog = page.getByRole('dialog', { name: 'End your shift?' });
  await dialog.getByLabel('Unpaid break (minutes)').fill('30');
  await dialog.getByRole('button', { name: 'End and save shift' }).click();
  await expect(page).toHaveURL(/\/shifts\?week=2026-12-07$/);

  const shifts = (await (await page.request.get('/api/shifts?from=2026-12-07&to=2026-12-07')).json()).shifts;
  expect(shifts).toHaveLength(1);
  expect(shifts[0]).toMatchObject({ jobId: job.id, date: '2026-12-07', start: '09:00', end: '17:00', breakMins: 30, minutes: 450, source: 'SHIFT_MODE' });
});

test("add tasks on a job, then download today's tasks for the calendar", async ({ page }) => {
  const job = await setup(page, 'ui-tasks');
  await page.goto(`/jobs/${job.id}?tab=Tasks`);
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.getByLabel('Task', { exact: true }).fill('Check fridge temperature');
  await page.getByLabel('Time', { exact: true }).fill('09:00');
  await page.getByLabel('Repeat every (minutes)').fill('120');
  await page.getByRole('button', { name: 'Save task' }).click();
  const list = page.getByRole('list', { name: 'Tasks' });
  await expect(list).toContainText('09:00, then every 2 h');

  await page.getByRole('switch', { name: 'Alarm for Check fridge temperature' }).click();
  await expect(page.getByRole('switch', { name: 'Alarm for Check fridge temperature' })).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('switch', { name: 'Alarm for Check fridge temperature' }).click();
  await expect(page.getByRole('switch', { name: 'Alarm for Check fridge temperature' })).toHaveAttribute('aria-checked', 'true');

  await page.clock.install({ time: new Date('2026-12-07T08:30:00Z') });
  await page.getByRole('link', { name: 'Open Shift mode' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: "Add today's tasks to my calendar" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('shift-tasks.ics');
  const ics = await (await file.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString());
  expect(ics).toContain('SUMMARY:Check fridge temperature');
  expect(ics).toContain('DTSTART:20261207T090000Z');
  expect(ics).toContain('BEGIN:VALARM');
});
