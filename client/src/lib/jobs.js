// Job colours, handed out in order (job.colorIndex) and used for dots and chart series alike.
// Validated as a categorical palette (dataviz validator, light surface): teal, orange, indigo, amber.
// Slate (the design's past-job grey) reads as grey in charts, so it is only used for the past-jobs timeline.
export const JOB_HEX = ['#0D9488', '#EA580C', '#4338CA', '#D97706'];
export const jobColor = (job) => JOB_HEX[(job?.colorIndex ?? 0) % JOB_HEX.length];

export const FREQUENCIES = [
  ['WEEKLY', 'Weekly'],
  ['FORTNIGHTLY', 'Fortnightly'],
  ['FOUR_WEEKLY', 'Every 4 weeks'],
  ['MONTHLY', 'Monthly'],
];
export const frequencyLabel = (f) => FREQUENCIES.find(([k]) => k === f)?.[1] ?? f;

const PERIOD_UNIT = { WEEKLY: [1, 'week'], FORTNIGHTLY: [2, 'week'], FOUR_WEEKLY: [4, 'week'], MONTHLY: [1, 'month'] };
export function arrearsLabel(job) {
  if (!job.arrearsPeriods) return 'paid in the same period';
  const [n, unit] = PERIOD_UNIT[job.payFrequency];
  const total = n * job.arrearsPeriods;
  return `${total} ${unit}${total > 1 ? 's' : ''} behind`;
}

const DAYS = [
  ['MON', 'Monday'],
  ['TUE', 'Tuesday'],
  ['WED', 'Wednesday'],
  ['THU', 'Thursday'],
  ['FRI', 'Friday'],
  ['SAT', 'Saturday'],
  ['SUN', 'Sunday'],
];

export function paydayOptions(frequency) {
  if (frequency !== 'MONTHLY') return DAYS.map(([k, d]) => [k, `Every ${d}`]);
  return [
    ['LAST_DAY', 'Last day of the month'],
    ...DAYS.map(([k, d]) => [`LAST_${k}`, `Last ${d} of the month`]),
    ...Array.from({ length: 28 }, (_, i) => [`DAY_${i + 1}`, `Day ${i + 1} of the month`]),
  ];
}
export const paydayLabel = (job) =>
  paydayOptions(job.payFrequency).find(([k]) => k === job.paydayRule)?.[1] ?? 'Not set';

export const PENSION_METHODS = [
  ['NONE', 'No workplace pension'],
  ['RELIEF_AT_SOURCE', 'Relief at source'],
  ['NET_PAY', 'Net pay arrangement'],
  ['SALARY_SACRIFICE', 'Salary sacrifice'],
];
export const pensionLabel = (m) => PENSION_METHODS.find(([k]) => k === m)?.[1] ?? m;

// "2025-09-01" -> "Sep 2025" / "1 Sep 2025", without timezone surprises.
const monthYear = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const formatMonthYear = (iso) => (iso ? monthYear.format(new Date(`${iso}T00:00:00Z`)) : '');
export const formatDate = (iso) => (iso ? dayMonthYear.format(new Date(`${iso}T00:00:00Z`)) : '');

export const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
