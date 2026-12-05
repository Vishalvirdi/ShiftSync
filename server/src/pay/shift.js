import { ShiftError, parseTime, londonInstant, londonParts, addDays, weekday, MINUTE, DAY_MINS } from './time.js';

// A shift as the pay code sees it:
// { date: 'YYYY-MM-DD', start: 'HH:mm', end: 'HH:mm', breakMins: 30 }
// If end is not after start, the shift ends the next day (a night shift).

export function isNightShift(shift) {
  return parseTime(shift.end) <= parseTime(shift.start);
}

// Real start and end instants, so UK clock changes are counted:
// a 22:00–06:00 shift is 7 h on the night the clocks go forward and 9 h when they go back.
export function shiftSpan(shift) {
  const startMins = parseTime(shift.start);
  const endMins = parseTime(shift.end);
  if (startMins === endMins) throw new ShiftError('end', 'The shift starts and ends at the same time');

  const endDate = endMins < startMins ? addDays(shift.date, 1) : shift.date;
  const startMs = londonInstant(shift.date, startMins);
  const endMs = londonInstant(endDate, endMins);
  const spanMins = Math.round((endMs - startMs) / MINUTE);
  return { startMs, endMs, spanMins };
}

// Paid minutes: end − start − unpaid break.
export function shiftMinutes(shift) {
  const { spanMins } = shiftSpan(shift);
  const breakMins = shift.breakMins ?? 0;
  if (!Number.isInteger(breakMins) || breakMins < 0) throw new ShiftError('breakMins', 'Break must be whole minutes');
  if (breakMins >= spanMins) throw new ShiftError('breakMins', 'The break is as long as the shift, or longer');
  return spanMins - breakMins;
}

// UK local date and minute-of-day for each paid minute of the shift.
// The unpaid break is taken from the middle of the shift.
export function paidMinuteTimeline(shift) {
  const { startMs, spanMins } = shiftSpan(shift);
  const paid = shiftMinutes(shift);
  const breakMins = spanMins - paid;
  const breakFrom = Math.floor(paid / 2);

  const first = londonParts(startMs);
  const last = londonParts(startMs + (spanMins - 1) * MINUTE);
  // No clock change during the shift (almost always): count wall-clock minutes directly.
  const steady = ((last.mins - first.mins + DAY_MINS) % DAY_MINS) === (spanMins - 1) % DAY_MINS;

  const out = [];
  for (let i = 0; i < spanMins; i++) {
    if (i >= breakFrom && i < breakFrom + breakMins) continue;
    if (steady) {
      const m = first.mins + i;
      out.push({ date: addDays(first.date, Math.floor(m / DAY_MINS)), mins: m % DAY_MINS });
    } else {
      out.push(londonParts(startMs + i * MINUTE));
    }
  }
  return out;
}

export const isSunday = (iso) => weekday(iso) === 0;
