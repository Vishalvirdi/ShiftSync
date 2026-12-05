// Money is whole pence everywhere. These two functions are the only place pounds appear.

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });

export function formatPence(pence) {
  if (pence == null) return '—';
  return gbp.format(pence / 100);
}

// "12.71", "£12.7", "12" -> 1271, 1270, 1200. Parsed as text, never as a float. null if invalid.
export function parsePoundsToPence(input) {
  const m = String(input).trim().replace(/^£/, '').match(/^(\d{1,4})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] || '0').padEnd(2, '0'));
}

// "5", "4.5" -> basis points 500, 450.
export function parsePercentToBp(input) {
  const m = String(input).trim().replace(/%$/, '').match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] || '0').padEnd(2, '0'));
}

export function formatBp(bp) {
  return `${(bp / 100).toString()}%`;
}

// "1.5" -> 15000 basis points (pay multiplier). null if invalid.
export function parseMultiplierToBp(input) {
  const m = String(input).trim().replace(/^[x×]|[x×]$/gi, '').match(/^(\d)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 10_000 + Number((m[2] || '0').padEnd(2, '0')) * 100;
}

export const formatMultiplier = (bp) => `×${bp / 10_000}`;

// Whole pounds for big totals: 489012 -> "£4,890".
const gbpWhole = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
export const formatPenceWhole = (pence) => (pence == null ? '—' : gbpWhole.format(Math.round(pence / 100)));

// Payslip amounts: "5,212.40", "£381.3", "0" -> pence (up to £9,999,999.99). "" -> null. Invalid -> undefined.
export function parseAmountToPence(input) {
  const s = String(input ?? '').trim().replace(/^£/, '').replace(/,/g, '');
  if (s === '') return null;
  const m = s.match(/^(\d{1,7})(?:\.(\d{1,2}))?$/);
  if (!m) return undefined;
  return Number(m[1]) * 100 + Number((m[2] || '0').padEnd(2, '0'));
}
// 38130 -> "381.30" for an input box.
export const penceToInput = (pence) => (pence == null ? '' : (pence / 100).toFixed(2));
