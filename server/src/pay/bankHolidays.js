import fs from 'node:fs';

// GOV.UK's bank holidays, bundled so the app (and tests) never depend on the network.
// In production the list is refreshed from GOV.UK once a day.
const FEED = 'https://www.gov.uk/bank-holidays.json';
const DIVISION = 'england-and-wales';

const bundled = JSON.parse(fs.readFileSync(new URL('./bank-holidays.json', import.meta.url), 'utf8'));
let dates = new Set(bundled.divisions[DIVISION]);

export const bankHolidays = () => dates;

export async function refreshBankHolidays() {
  try {
    const res = await fetch(FEED, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return;
    const json = await res.json();
    const fresh = json[DIVISION]?.events?.map((e) => e.date);
    if (fresh?.length) dates = new Set([...bundled.divisions[DIVISION], ...fresh]);
  } catch {
    // Keep the bundled list.
  }
}

export function startBankHolidayRefresh() {
  refreshBankHolidays();
  setInterval(refreshBankHolidays, 24 * 60 * 60 * 1000).unref();
}
