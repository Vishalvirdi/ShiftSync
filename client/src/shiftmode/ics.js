// "Add today's tasks to my calendar": an .ics file with an alert on each ring, built in the
// browser. The phone's calendar then reminds you even when ShiftSync is closed.
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const utc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

// Lines over 75 octets are folded (RFC 5545).
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
    }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function tasksIcs(occurrences, employer, nowMs = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ShiftSync//Shift tasks//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const o of occurrences) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${o.key}@shiftsync`,
      `DTSTAMP:${utc(nowMs)}`,
      `DTSTART:${utc(o.atMs)}`,
      `DTEND:${utc(o.atMs + 5 * 60_000)}`,
      `SUMMARY:${esc(o.label)}`,
      `DESCRIPTION:${esc(`${employer} shift task (ShiftSync)`)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(o.label)}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

export function downloadIcs(text, fileName) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
