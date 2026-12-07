// CSV for spreadsheets (RFC 4180, CRLF line ends).
// Text that starts with = + - @ or a tab/CR could run as a formula in Excel or Sheets,
// so it gets a leading apostrophe. Real numbers are left alone.
const FORMULA_START = /^[=+\-@\t\r]/;
const NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(value) {
  if (value == null) return '';
  let text = String(value);
  if (typeof value === 'string' && FORMULA_START.test(text) && !NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// columns: [{ header, value: (row) => any }]
export function toCsv(columns, rows) {
  const lines = [columns.map((c) => csvCell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvCell(c.value(row))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

// Pence as pounds with two decimals: 38130 -> "381.30". Empty stays empty.
export function pounds(pence) {
  if (pence == null) return null;
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(pence);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

// Minutes as decimal hours: 450 -> "7.50".
export const hours = (mins) => (mins == null ? null : (mins / 60).toFixed(2));

// Basis points as a percent: 500 -> "5.00".
export const percent = (bp) => (bp == null ? null : (bp / 100).toFixed(2));
