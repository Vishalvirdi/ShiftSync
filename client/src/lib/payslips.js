import { ApiError } from './api.js';
import { formatPence } from './money.js';
import { formatHours } from './time.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';

// Multipart upload (the JSON api() helper can't send files).
export async function uploadPayslip({ jobId, file }) {
  const body = new FormData();
  body.append('jobId', jobId);
  body.append('file', file);
  const res = await fetch('/api/payslips', { method: 'POST', body, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Upload failed', data.details);
  return data.payslip;
}

// Tax year (by its starting year) that a date falls in: 6 April to 5 April.
export const taxYearStartOf = (iso) => {
  const y = Number(iso.slice(0, 4));
  return iso >= `${y}-04-06` ? y : y - 1;
};
export const taxYearLabel = (start) => `${start}/${String(start + 1).slice(2)}`;

const hoursDiff = (m) => formatHours(Math.abs(m));

// One status for a payslip, most important first.
export function payslipStatus(p) {
  if (p.status === 'DRAFT') return { tone: 'neutral', label: 'Needs checking' };
  if (p.check.status === 'MISMATCH') return { tone: 'warning', label: "Doesn't add up" };
  const c = p.comparison;
  if (c?.flagged) {
    if (c.differenceMinutes > 0) return { tone: 'warning', label: `${hoursDiff(c.differenceMinutes)} short` };
    if (c.differencePence > 0) return { tone: 'warning', label: `${formatPence(c.differencePence)} short` };
    return { tone: 'warning', label: `${formatPence(-c.differencePence)} more than logged` };
  }
  if (c) return { tone: 'success', label: 'Matches your shifts' };
  return { tone: 'neutral', label: 'Checked' };
}

// "Logged 32 h / £406.72. Paid 30 h / £381.30. Difference 2 h / £25.42."
export function comparisonSentence(c) {
  const h = (m) => (m == null ? '? h' : formatHours(m));
  const parts = [
    `Logged ${h(c.logged.minutes)} / ${formatPence(c.logged.grossPence)}.`,
    `Paid ${h(c.paid.minutes)} / ${formatPence(c.paid.grossPence)}.`,
  ];
  const dm = c.differenceMinutes == null ? null : formatHours(Math.abs(c.differenceMinutes));
  const dp = c.differencePence == null ? null : formatPence(Math.abs(c.differencePence));
  parts.push(`Difference ${[dm, dp].filter(Boolean).join(' / ')}.`);
  return parts.join(' ');
}
