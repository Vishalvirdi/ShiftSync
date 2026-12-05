import { MINIMUM_WAGE } from './rates-2026-27.js';

// Age on a date, from birth month and year only. We assume the birthday is the 1st
// of the birth month (we never store the day).
export function ageOn(birthMonth, birthYear, date) {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return y - birthYear - (m < birthMonth ? 1 : 0);
}

// The legal minimum hourly rate (pence) for an age on a date, or null before our data starts.
export function minimumWageOn(age, date) {
  const table = [...MINIMUM_WAGE].reverse().find((t) => t.from <= date);
  if (!table) return null;
  return table.bands.find((b) => age >= b.minAge).pence;
}

// null if fine, or { age, minimumPence, ratePence } if the rate is below the minimum.
// Apprentices in their first year can legally be paid the apprentice rate; we don't know
// who is an apprentice, so the warning says to check.
export function checkMinimumWage(ratePence, user, date) {
  const age = ageOn(user.birthMonth, user.birthYear, date);
  if (age < 16) return null;
  const minimumPence = minimumWageOn(age, date);
  if (minimumPence == null || ratePence >= minimumPence) return null;
  return { age, minimumPence, ratePence };
}
