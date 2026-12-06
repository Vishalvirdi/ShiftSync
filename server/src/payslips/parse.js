// Turn figures as printed on a payslip into numbers. The AI only copies text; code does this.

// "£1,234.56", "1234.56", "-£5.00", "(5.00)", "381.3" -> pence. Anything else -> null.
export function parseMoney(raw) {
  if (raw == null) return null;
  let s = String(raw).trim().replace(/\s+/g, '');
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { negative = true; s = s.slice(1); }
  s = s.replace(/^£/, '').replace(/^-/, () => { negative = true; return ''; });
  if (s.endsWith('CR') || s.endsWith('cr')) s = s.slice(0, -2);
  if (!/^\d{1,3}(,\d{3})*(\.\d{1,2})?$|^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [pounds, pence = ''] = s.replace(/,/g, '').split('.');
  const value = Number(pounds) * 100 + Number(pence.padEnd(2, '0'));
  return negative ? -value : value;
}

// "30", "30.00", "30.5", "37.25 hrs", "30:15", "30h 15m" -> minutes. Anything else -> null.
export function parseHours(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase().replace(/\s*(hours|hrs|hr|h)$/, '');
  let m;
  if ((m = s.match(/^(\d{1,3}):([0-5]\d)$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d{1,3})\s*h\s*(\d{1,2})\s*m?$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d{1,3})(?:\.(\d{1,2}))?$/))) return Math.round(Number(`${m[1]}.${m[2] ?? 0}`) * 60);
  return null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const valid = (y, mo, d) => {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && y >= 2000 && y <= 2100;
};
const iso = (y, mo, d) => (valid(y, mo, d) ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
const fullYear = (y) => (y < 100 ? 2000 + y : y);

// UK dates: "13/11/2026", "13-11-26", "13.11.2026", "13 Nov 2026", "13th November 2026", "2026-11-13".
export function parseDate(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
  let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) return iso(fullYear(+m[3]), +m[2], +m[1]);
  if ((m = s.match(/^(?:[a-z]+ )?(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3})[a-z]* (\d{2}|\d{4})$/))) {
    const mo = MONTHS.indexOf(m[2]) + 1;
    return mo ? iso(fullYear(+m[3]), mo, +m[1]) : null;
  }
  return null;
}
