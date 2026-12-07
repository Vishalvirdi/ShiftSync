// README screenshots and a demo video, from a demo account full of made-up data.
//
//   npm run dev  (or npm run build && npm start), then in another terminal:
//   npm run screenshots                       uses http://localhost:5173
//   npm run screenshots -- --url http://localhost:3000
//
// Writes docs/screenshots/*.png and docs/screenshots/demo.webm. For a GIF (needs ffmpeg):
//   ffmpeg -i docs/screenshots/demo.webm -vf "fps=10,scale=480:-1:flags=lanczos" docs/screenshots/demo.gif
//
// It creates a new demo account every run, so it only runs against localhost.
import { mkdirSync, renameSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';
import { payslipPdf, pdfUpload, ROSA_PAYSLIP } from '../tests/payslipFiles.js';

const argUrl = process.argv.indexOf('--url');
const base = (argUrl > -1 ? process.argv[argUrl + 1] : 'http://localhost:5173').replace(/\/$/, '');
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) {
  console.error('Screenshots make a demo account, so they only run against localhost.');
  process.exit(1);
}
const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

const browser = await chromium.launch();
const desktop = await browser.newContext({ viewport: { width: 1280, height: 860 }, recordVideo: { dir: OUT, size: { width: 1280, height: 860 } } });
const page = await desktop.newPage();
const api = page.request;
const post = async (path, data, method = 'post') => {
  const res = await api[method](`${base}/api${path}`, { data, headers: { Origin: base } });
  if (!res.ok()) throw new Error(`${method.toUpperCase()} ${path}: ${res.status()} ${await res.text()}`);
  return res.status() === 204 ? null : res.json();
};

// ---- demo data ----
await post('/auth/register', { email: `demo-${Date.now()}@example.com`, password: 'demo-password-123', birthMonth: 6, birthYear: 2002 });
const rosa = (await post('/jobs', {
  employer: 'Café Rosa', title: 'Barista', startDate: '2025-09-01', payFrequency: 'WEEKLY', paydayRule: 'FRI', arrearsPeriods: 1,
  initialRatePence: 1271, sundayMultiplierBp: 15000, pensionMethod: 'RELIEF_AT_SOURCE', pensionPercentBp: 300,
})).job;
const fresh = (await post('/jobs', {
  employer: 'FreshMart', title: 'Shop assistant', startDate: '2025-09-15', payFrequency: 'MONTHLY', paydayRule: 'LAST_FRI', initialRatePence: 1285,
})).job;

// Eight weeks of shifts: Café Rosa weekday mornings, FreshMart weekend afternoons.
for (let d = addDays(today, -56); d <= today; d = addDays(d, 1)) {
  const w = weekday(d);
  if ([1, 3, 5].includes(w)) await post('/shifts', { jobId: rosa.id, date: d, start: '07:30', end: '13:30', breakMins: 20 });
  if (w === 6) await post('/shifts', { jobId: fresh.id, date: d, start: '12:00', end: '20:00', breakMins: 30 });
  if (w === 0 && d > addDays(today, -28)) await post('/shifts', { jobId: rosa.id, date: d, start: '09:00', end: '15:00', breakMins: 0 });
}
await post('/tasks', { jobId: rosa.id, label: 'Turn on the coffee machine', atMins: 450 });
await post('/tasks', { jobId: rosa.id, label: 'Check the fridge temperature', afterMins: 60, repeatMins: 120 });

const upload = await api.post(`${base}/api/payslips`, { headers: { Origin: base }, multipart: { jobId: rosa.id, file: pdfUpload(await payslipPdf(ROSA_PAYSLIP), 'cafe-rosa-13-nov.pdf') } });
const slip = (await upload.json()).payslip;
await post(`/payslips/${slip.id}/confirm`);
await post(`/pension/${rosa.id}/scheme`, { provider: 'Nest', employerPercentBp: 300 }, 'put');
await post(`/pension/${rosa.id}/pots`, { date: addDays(today, -1), valuePence: 48_210 });

// ---- screenshots ----
async function shot(name, path, ready) {
  await page.goto(`${base}${path}`);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  if (ready) await ready();
  await page.waitForTimeout(800); // charts animate in
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`${OUT}/${name}.png`);
}
await shot('home', '/');
await shot('shifts', '/shifts');
await shot('payslip', `/payslips/${slip.id}`);
await shot('pension', '/pension');
await shot('shift-mode', '/shift-mode');
await shot('more', '/more');

const video = page.video();
const session = await desktop.storageState();
await desktop.close();
renameSync(await video.path(), `${OUT}/demo.webm`);
console.log(`${OUT}/demo.webm`);

// Home on a phone, same demo account.
const phone = await browser.newContext({ ...devices['Pixel 7'], storageState: session });
const mobile = await phone.newPage();
await mobile.goto(`${base}/`);
await mobile.getByRole('heading', { level: 1 }).first().waitFor();
await mobile.waitForTimeout(800);
await mobile.screenshot({ path: `${OUT}/phone-home.png` });
console.log(`${OUT}/phone-home.png`);

await browser.close();
