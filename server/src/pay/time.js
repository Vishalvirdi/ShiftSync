// Time helpers. Everything is whole minutes; wall-clock times are UK local (Europe/London).

const TZ = 'Europe/London';
const MINUTE = 60_000;
const DAY_MINS = 1440;

export class ShiftError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

// "HH:mm" -> minutes after midnight. 00:00–23:59 only.
export function parseTime(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm));
  if (!m) throw new ShiftError('time', `"${hhmm}" is not a time like 09:30`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatTime(mins) {
  const m = ((mins % DAY_MINS) + DAY_MINS) % DAY_MINS;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// ---- dates as "YYYY-MM-DD" strings ----
const toUtcDay = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromUtcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (iso, n) => fromUtcDay(toUtcDay(iso) + n * DAY_MINS * MINUTE);
export const daysBetween = (a, b) => Math.round((toUtcDay(b) - toUtcDay(a)) / (DAY_MINS * MINUTE));
export const weekday = (iso) => new Date(toUtcDay(iso)).getUTCDay(); // 0 = Sunday

// Monday of the week containing iso.
export const weekStart = (iso) => addDays(iso, -((weekday(iso) + 6) % 7));

// ---- UK local time <-> instants ----
const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

// UK offset from UTC in minutes at an instant (0 in winter, 60 in summer).
function londonOffset(ms) {
  const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - Math.floor(ms / MINUTE) * MINUTE) / MINUTE);
}

// The instant of UK wall-clock time `mins` on `iso`. A time skipped by the clocks going
// forward lands an hour later; a repeated time (clocks going back) is the later one.
export function londonInstant(iso, mins) {
  const guess = toUtcDay(iso) + mins * MINUTE;
  const off1 = londonOffset(guess);
  const utc = guess - off1 * MINUTE;
  const off2 = londonOffset(utc);
  return off2 === off1 ? utc : guess - off2 * MINUTE;
}

// UK local date and minute-of-day at an instant.
export function londonParts(ms) {
  const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, mins: +p.hour * 60 + +p.minute };
}

export function todayUK(now = Date.now()) {
  return londonParts(now).date;
}

export { MINUTE, DAY_MINS };
