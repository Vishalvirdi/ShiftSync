// Date helpers for "YYYY-MM-DD" strings (no time zones involved).
const DAY = 86_400_000;
const toMs = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (iso, n) => fromMs(toMs(iso) + n * DAY);
export const weekday = (iso) => new Date(toMs(iso)).getUTCDay();
// First day of the week containing iso; startDay 0 = Sunday, 1 = Monday (default) ...
export const weekStart = (iso, startDay = 1) => addDays(iso, -((weekday(iso) - startDay + 7) % 7));

const fmt = (opts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts });
const dayMonth = fmt({ day: 'numeric', month: 'short' });
const day = fmt({ day: 'numeric' });
const dayHeading = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const longDate = fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// "1–7 Dec" or "30 Nov – 6 Dec"
export function formatWeekRange(monday) {
  const sunday = addDays(monday, 6);
  const a = new Date(toMs(monday));
  const b = new Date(toMs(sunday));
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${day.format(a)}–${dayMonth.format(b)}`
    : `${dayMonth.format(a)} – ${dayMonth.format(b)}`;
}

export const formatDayHeading = (iso) => dayHeading.format(new Date(toMs(iso))); // "Mon 1 Dec"
export const formatLongDate = (iso) => longDate.format(new Date(toMs(iso))); // "Mon 1 Dec 2026"

// 420 -> "7 h", 450 -> "7.5 h", 405 -> "6.75 h"
export function formatHours(minutes) {
  const h = Math.round((minutes / 60) * 100) / 100;
  return `${h} h`;
}

export const isNight = (start, end) => !!start && !!end && end <= start;

const monthLong = fmt({ month: 'long' });
const monthShort = fmt({ month: 'short' });
export const formatMonth = (iso) => monthLong.format(new Date(toMs(iso))); // "December"
export const formatMonthShort = (yyyymm) => monthShort.format(new Date(toMs(`${yyyymm}-01`))); // "Dec"
export const formatDayMonth = (iso) => dayMonth.format(new Date(toMs(iso))); // "19 Oct"
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
