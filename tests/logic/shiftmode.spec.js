// Shift mode timing: which alarms ring when. Uses local times, like the phone does.
import { test, expect } from '@playwright/test';
import {
  taskOccurrences, dueAlarms, nextAlarm, missedAlarms, markDone, snooze, emptyAlarmState, shiftFromTimes, describeTask,
} from '../../client/src/shiftmode/schedule.js';
import { tasksIcs } from '../../client/src/shiftmode/ics.js';

const at = (h, m = 0, day = 7) => new Date(2026, 11, day, h, m).getTime(); // 7 Dec 2026, local time
const task = (id, label, extra) => ({ id, label, atMins: null, afterMins: null, repeatMins: null, enabled: true, ...extra });
const hm = (ms) => { const d = new Date(ms); return `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

test.describe('when tasks ring', () => {
  test('a clock time, after-start gaps and repeats', () => {
    const tasks = [
      task('pan', 'Turn on the pan', { atMins: 10 * 60 + 30 }),
      task('till', 'Count the till', { afterMins: 15 }),
      task('fridge', 'Check fridge temperature', { atMins: 9 * 60, repeatMins: 120 }),
    ];
    const occ = taskOccurrences(tasks, at(9, 0), 8 * 60);
    expect(occ.map((o) => `${hm(o.atMs)} ${o.label}`)).toEqual([
      '7 09:00 Check fridge temperature',
      '7 09:15 Count the till',
      '7 10:30 Turn on the pan',
      '7 11:00 Check fridge temperature',
      '7 13:00 Check fridge temperature',
      '7 15:00 Check fridge temperature',
      '7 17:00 Check fridge temperature',
    ]);
  });
  test('on a night shift, an early-morning task is the next day', () => {
    const occ = taskOccurrences([task('a', 'Mop the floor', { atMins: 60 })], at(22, 0), 8 * 60);
    expect(occ.map((o) => hm(o.atMs))).toEqual(['8 01:00']);
  });
  test('switched-off tasks never ring', () => {
    expect(taskOccurrences([task('a', 'x', { atMins: 600, enabled: false })], at(9))).toEqual([]);
  });
  test('starting with seconds on the clock still rings a task due that minute', () => {
    const occ = taskOccurrences([task('a', 'x', { atMins: 9 * 60 })], at(9, 0) + 40_000, 60);
    expect(occ.map((o) => hm(o.atMs))).toEqual(['7 09:00']);
  });
});

test.describe('ringing, snooze and done', () => {
  const occ = taskOccurrences([task('pan', 'Turn on the pan', { atMins: 630 })], at(10, 0));
  const key = occ[0].key;

  test('rings at 10:30, not before', () => {
    expect(dueAlarms(occ, emptyAlarmState(), at(10, 29) + 59_000)).toEqual([]);
    expect(dueAlarms(occ, emptyAlarmState(), at(10, 30)).map((a) => a.label)).toEqual(['Turn on the pan']);
    expect(nextAlarm(occ, emptyAlarmState(), at(10, 0)).ringMs).toBe(at(10, 30));
  });
  test('snooze brings it back 2 minutes later', () => {
    const s = snooze(emptyAlarmState(), key, at(10, 30) + 5_000);
    expect(dueAlarms(occ, s, at(10, 31) + 59_000)).toEqual([]);
    expect(nextAlarm(occ, s, at(10, 31)).ringMs).toBe(at(10, 32));
    expect(dueAlarms(occ, s, at(10, 32))).toHaveLength(1);
  });
  test('done stops it for good', () => {
    const s = markDone(snooze(emptyAlarmState(), key, at(10, 30)), key);
    expect(dueAlarms(occ, s, at(10, 45))).toEqual([]);
    expect(nextAlarm(occ, s, at(10, 45))).toBeNull();
  });
  test('it keeps ringing until you tap something', () => {
    expect(dueAlarms(occ, emptyAlarmState(), at(11, 20))).toHaveLength(1);
  });
  test('an alarm from over an hour ago (phone was locked) is listed as missed, not rung', () => {
    expect(dueAlarms(occ, emptyAlarmState(), at(11, 31))).toEqual([]);
    expect(missedAlarms(occ, emptyAlarmState(), at(11, 31)).map((m) => m.label)).toEqual(['Turn on the pan']);
  });
});

test('the shift to save when it ends', () => {
  expect(shiftFromTimes(at(9, 2) + 30_000, at(17, 5) + 10_000, 30)).toEqual({
    date: '2026-12-07', start: '09:02', end: '17:05', breakMins: 30, minutes: 483,
  });
  expect(shiftFromTimes(at(22, 0), at(6, 0, 8))).toMatchObject({ date: '2026-12-07', start: '22:00', end: '06:00', minutes: 480 });
});

test('task descriptions', () => {
  expect(describeTask({ atMins: 630 })).toBe('10:30');
  expect(describeTask({ afterMins: 15 })).toBe('15 min after start');
  expect(describeTask({ atMins: 540, repeatMins: 120 })).toBe('09:00, then every 2 h');
  expect(describeTask({ afterMins: 90, repeatMins: 30 })).toBe('1 h 30 min after start, then every 30 min');
});

test('calendar file: one event with an alert per ring', () => {
  const occ = taskOccurrences([task('pan', 'Turn on the pan; then, wipe', { atMins: 630 })], at(10, 0));
  const ics = tasksIcs(occ, 'Café Rosa', Date.UTC(2026, 11, 7, 9, 0));
  expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  expect(ics).toContain('SUMMARY:Turn on the pan\; then\\, wipe');
  expect(ics).toContain(`DTSTART:${new Date(at(10, 30)).toISOString().replace(/[-:]/g, '').replace('.000', '')}`);
  expect(ics.match(/BEGIN:VALARM\r\nACTION:DISPLAY/g)).toHaveLength(1);
  expect(ics).toContain('TRIGGER:PT0M');
  expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
});
