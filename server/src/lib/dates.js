// Date-only values ("2026-12-04") are stored as UTC midnight in @db.Date columns.
// "Today" is always the UK calendar date, not the server's or UTC's.

export function todayUK(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now); // YYYY-MM-DD
}

export function toDbDate(iso) {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function fromDbDate(date) {
  return date ? date.toISOString().slice(0, 10) : null;
}

// A job has ended once its end date is in the past (the last day itself is still CURRENT).
// Worked out on read, so a job with a future end date becomes PAST by itself.
export const jobStatus = (endDateIso, today = todayUK()) => (endDateIso && endDateIso < today ? 'PAST' : 'CURRENT');
