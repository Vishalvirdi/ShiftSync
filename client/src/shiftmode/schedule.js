// Shift mode timing, in the phone's local time. Pure functions: no React, no browser APIs,
// so tests can run them directly.
const MIN = 60_000;
export const HORIZON_MINS = 16 * 60; // look this far ahead from the start of a shift
export const SNOOZE_MINS = 2;
export const MISSED_AFTER_MINS = 60; // alarms older than this (e.g. phone was locked) don't ring

const floorToMinute = (ms) => Math.floor(ms / MIN) * MIN;

// Local wall-clock time on the day of `ms`, plus `dayOffset` days. Handles clock changes.
function localAt(ms, mins, dayOffset = 0) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + dayOffset, Math.floor(mins / 60), mins % 60).getTime();
}

// Every ring of every enabled task during a shift that starts at startMs.
// A clock-time task rings at the first time it comes round at or after the start (so a 01:00
// task on a night shift is the next day). Repeats run until the horizon.
export function taskOccurrences(tasks, startMs, horizonMins = HORIZON_MINS) {
  const start = floorToMinute(startMs);
  const end = start + horizonMins * MIN;
  const out = [];
  for (const t of tasks) {
    if (!t.enabled) continue;
    let at;
    if (t.afterMins != null) at = start + t.afterMins * MIN;
    else {
      at = localAt(start, t.atMins);
      if (at < start) at = localAt(start, t.atMins, 1);
    }
    for (let n = 0; at <= end && n < 500; n++) {
      out.push({ key: `${t.id}@${at}`, taskId: t.id, label: t.label, atMs: at });
      if (!t.repeatMins) break;
      at += t.repeatMins * MIN;
    }
  }
  return out.sort((a, b) => a.atMs - b.atMs || a.label.localeCompare(b.label));
}

// What you did with each ring: { [key]: { status: 'done' } | { status: 'snoozed', untilMs } }.
export const emptyAlarmState = () => ({});

const ringTime = (o, state) => {
  const s = state[o.key];
  if (!s) return o.atMs;
  return s.status === 'snoozed' ? s.untilMs : null;
};

// Rings due now, oldest first. Each keeps ringing until Done or Snooze.
export function dueAlarms(occurrences, state, nowMs) {
  return occurrences
    .map((o) => ({ ...o, ringMs: ringTime(o, state) }))
    .filter((o) => o.ringMs != null && o.ringMs <= nowMs && nowMs - o.ringMs < MISSED_AFTER_MINS * MIN)
    .sort((a, b) => a.ringMs - b.ringMs);
}

// Rings that came and went while the page couldn't ring (asleep, locked) and were never handled.
export function missedAlarms(occurrences, state, nowMs) {
  return occurrences.filter((o) => {
    const t = ringTime(o, state);
    return t != null && nowMs - t >= MISSED_AFTER_MINS * MIN;
  });
}

// The next ring still to come.
export function nextAlarm(occurrences, state, nowMs) {
  return (
    occurrences
      .map((o) => ({ ...o, ringMs: ringTime(o, state) }))
      .filter((o) => o.ringMs != null && o.ringMs > nowMs)
      .sort((a, b) => a.ringMs - b.ringMs)[0] ?? null
  );
}

export const markDone = (state, key) => ({ ...state, [key]: { status: 'done' } });
export const snooze = (state, key, nowMs) => ({ ...state, [key]: { status: 'snoozed', untilMs: floorToMinute(nowMs) + SNOOZE_MINS * MIN } });

// "10:30", "+15 min after start", "every 2 h"
export function describeTask(t) {
  const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const dur = (m) => (m % 60 === 0 ? `${m / 60} h` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  const when = t.atMins != null ? hhmm(t.atMins) : `${dur(t.afterMins)} after start`;
  return t.repeatMins ? `${when}, then every ${dur(t.repeatMins)}` : when;
}

// The shift to save when it ends: local date and HH:mm of the real start and end.
export function shiftFromTimes(startMs, endMs, breakMins = 0) {
  const pad = (n) => String(n).padStart(2, '0');
  const s = new Date(floorToMinute(startMs));
  const e = new Date(floorToMinute(endMs));
  return {
    date: `${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}`,
    start: `${pad(s.getHours())}:${pad(s.getMinutes())}`,
    end: `${pad(e.getHours())}:${pad(e.getMinutes())}`,
    breakMins,
    minutes: Math.round((floorToMinute(endMs) - floorToMinute(startMs)) / MIN),
  };
}
