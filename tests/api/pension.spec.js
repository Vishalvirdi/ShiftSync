import { test, expect } from '@playwright/test';
import { newUser, createJob, cafeRosa } from '../helpers.js';
import { payslipPdf, pdfUpload, ROSA_PAYSLIP } from '../payslipFiles.js';

const todayUK = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rosaWithPension = { ...cafeRosa, initialRatePence: 1271, pensionMethod: 'RELIEF_AT_SOURCE', pensionPercentBp: 300 };

// A Café Rosa payslip for the week paid on payDate ("dd/mm/yyyy"), confirmed unless told otherwise.
async function payslip(api, jobId, payDate, { confirm = true } = {}) {
  const lines = ROSA_PAYSLIP.filter((l) => !l.startsWith('Period')).map((l) => (l.startsWith('Pay date') ? `Pay date: ${payDate}` : l));
  const res = await api.post('/api/payslips', { multipart: { jobId, file: pdfUpload(await payslipPdf(lines)) } });
  expect(res.status(), await res.text()).toBe(201);
  const slip = (await res.json()).payslip;
  if (confirm) expect((await api.post(`/api/payslips/${slip.id}/confirm`)).status()).toBe(200);
  return slip;
}
const pensionOf = async (api, jobId) => (await (await api.get('/api/pension')).json()).pensions.find((p) => p.jobId === jobId);

test('three payslips give the right contribution total', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'pension3');
  const job = await createJob(api, rosaWithPension);
  const slips = [];
  for (const d of ['13/11/2026', '20/11/2026', '27/11/2026']) slips.push(await payslip(api, job.id, d));
  await payslip(api, job.id, '04/12/2026', { confirm: false }); // a draft doesn't count

  // Each: you £11.44 + employer £6.86 + relief £2.86 (a quarter of yours).
  let p = await pensionOf(api, job.id);
  expect(p.totals).toEqual({ employeePence: 3432, employerPence: 2058, reliefPence: 858, totalPence: 6348 });
  expect(p.contributions.map((c) => c.date)).toEqual(['2026-11-27', '2026-11-20', '2026-11-13']);
  expect(p.scheme).toBeNull();

  // Fixing a confirmed payslip's pension figure updates the total.
  await api.patch(`/api/payslips/${slips[0].id}`, { data: { pensionPence: 1200, netPence: 36930 } });
  p = await pensionOf(api, job.id);
  expect(p.totals.employeePence).toBe(3488);
  expect(p.totals.reliefPence).toBe(300 + 286 + 286);

  // Net pay arrangement: relief comes through tax instead, so none is added.
  await api.patch(`/api/jobs/${job.id}`, { data: { pensionMethod: 'NET_PAY' } });
  expect((await pensionOf(api, job.id)).totals.reliefPence).toBe(0);

  // Deleting a payslip removes its contribution.
  await api.delete(`/api/payslips/${slips[1].id}`);
  expect((await pensionOf(api, job.id)).contributions).toHaveLength(2);
});

test('adding a pot value updates the chart data', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'pot');
  const job = await createJob(api, rosaWithPension);
  await payslip(api, job.id, '13/11/2026');
  const today = todayUK();

  // Pot values need the scheme set up first.
  expect((await api.post(`/api/pension/${job.id}/pots`, { data: { date: today, valuePence: 2000 } })).status()).toBe(400);
  const setup = await api.put(`/api/pension/${job.id}/scheme`, { data: { provider: 'Nest', employerPercentBp: 300 } });
  expect(setup.status()).toBe(200);
  let p = (await setup.json()).pensions[0];
  expect(p.scheme).toMatchObject({ provider: 'Nest', link: 'https://www.nestpensions.org.uk', employerPercentBp: 300 });
  expect(p.reminderDue).toBe(true);
  expect(p.series.every((m) => m.potPence === null)).toBe(true);
  expect((await (await api.get('/api/pension/reminders')).json()).reminders).toEqual([
    { jobId: job.id, employer: 'Café Rosa', provider: 'Nest', link: 'https://www.nestpensions.org.uk', lastPot: null },
  ]);

  const added = await api.post(`/api/pension/${job.id}/pots`, { data: { date: today, valuePence: 2150 } });
  expect(added.status()).toBe(201);
  p = (await added.json()).pensions[0];
  expect(p.series.at(-1)).toMatchObject({ month: `${today.slice(0, 7)}-01`, paidInPence: 2116, potPence: 2150 });
  expect(p).toMatchObject({ latestPot: { date: today, valuePence: 2150 }, growthPence: 34, reminderDue: false });
  expect((await (await api.get('/api/pension/reminders')).json()).reminders).toEqual([]);

  // Same date again replaces it; an older one goes into the history.
  await api.post(`/api/pension/${job.id}/pots`, { data: { date: today, valuePence: 2200 } });
  p = (await (await api.post(`/api/pension/${job.id}/pots`, { data: { date: addDays(today, -40), valuePence: 1000 } })).json()).pensions[0];
  expect(p.potValues.map((v) => v.valuePence)).toEqual([2200, 1000]);
  expect(p.series.at(-1).potPence).toBe(2200);

  // Not in the future, not someone else's.
  expect((await api.post(`/api/pension/${job.id}/pots`, { data: { date: addDays(today, 1), valuePence: 1 } })).status()).toBe(400);
  const { api: other } = await newUser(playwright, baseURL, 'pot-other');
  expect((await other.post(`/api/pension/${job.id}/pots`, { data: { date: today, valuePence: 1 } })).status()).toBe(404);
  expect((await other.put(`/api/pension/${job.id}/scheme`, { data: { provider: 'x' } })).status()).toBe(404);
  expect((await other.delete(`/api/pension/pots/${p.potValues[0].id}`)).status()).toBe(404);
  expect((await (await other.get('/api/pension')).json()).pensions).toEqual([]);

  // Deleting a pot value.
  expect((await api.delete(`/api/pension/pots/${p.potValues[1].id}`)).status()).toBe(204);
  expect((await pensionOf(api, job.id)).potValues).toHaveLength(1);
});

test('scheme settings are checked', async ({ playwright, baseURL }) => {
  const { api } = await newUser(playwright, baseURL, 'scheme');
  const job = await createJob(api, rosaWithPension);
  expect((await api.put(`/api/pension/${job.id}/scheme`, { data: { provider: '' } })).status()).toBe(400);
  expect((await api.put(`/api/pension/${job.id}/scheme`, { data: { provider: 'Aviva', websiteUrl: 'http://example.com' } })).status()).toBe(400);
  const ok = await api.put(`/api/pension/${job.id}/scheme`, { data: { provider: 'Aviva', websiteUrl: 'https://www.aviva.co.uk', employerPercentBp: 500 } });
  expect((await ok.json()).pensions[0].scheme).toMatchObject({ provider: 'Aviva', link: 'https://www.aviva.co.uk', employerPercentBp: 500 });
  expect((await api.delete(`/api/pension/${job.id}/scheme`)).status()).toBe(204);
  expect((await pensionOf(api, job.id)).scheme).toBeNull(); // still listed: the job has a pension method
});
