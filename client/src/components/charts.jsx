import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ComposedChart, Line } from 'recharts';
import { JOB_HEX } from '../lib/jobs.js';
import { formatPence } from '../lib/money.js';
import { formatHours, formatDayMonth, formatMonthShort } from '../lib/time.js';

// Shared chart style (dataviz spec): bars <= 24px, 4px rounded top, 2px surface gap between
// stacked segments, recessive grid and axes, hover tooltip, legend for 2+ series,
// and a hidden table so screen readers get the numbers.
const SURFACE = '#ffffff';
const AXIS = { fontSize: 11, fill: '#64748b' };
const GRID = '#eef2f6';

function TooltipBox({ title, rows }) {
  return (
    <div className="rounded-xl border border-outline bg-surface-card px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-slate-900">{title}</p>
      {rows.map(([label, value, color]) => (
        <p key={label} className="flex items-center justify-between gap-4 text-slate-600">
          <span className="flex items-center gap-1.5">
            {color && <span className="size-2 rounded-full" style={{ background: color }} />}
            {label}
          </span>
          <span className="font-semibold text-slate-900">{value}</span>
        </p>
      ))}
    </div>
  );
}

// Stacked bars: hours per week, one segment per job.
export function HoursPerWeekChart({ weeks, jobs }) {
  const data = weeks.map((w) => ({
    label: formatDayMonth(w.start),
    ...Object.fromEntries(jobs.map((j) => [j.id, Math.round(((w.byJob[j.id] ?? 0) / 60) * 100) / 100])),
    total: w.minutes,
  }));
  const color = (j) => JOB_HEX[j.colorIndex % JOB_HEX.length];

  return (
    <>
      <div className="h-48" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={0} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={48} unit=" h" />
            <Tooltip
              cursor={{ fill: '#f1f5f9' }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipBox
                    title={`Week of ${label}`}
                    rows={[
                      ...jobs.map((j) => [j.employer, `${payload[0].payload[j.id]} h`, color(j)]),
                      ['Total', formatHours(payload[0].payload.total)],
                    ]}
                  />
                ) : null
              }
            />
            {jobs.map((j, i) => (
              <Bar
                key={j.id}
                dataKey={j.id}
                stackId="hours"
                fill={color(j)}
                stroke={SURFACE}
                strokeWidth={2}
                maxBarSize={24}
                radius={i === jobs.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Hours per week by job</caption>
        <thead>
          <tr>
            <th>Week of</th>
            {jobs.map((j) => (
              <th key={j.id}>{j.employer}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th>{d.label}</th>
              {jobs.map((j) => (
                <td key={j.id}>{d[j.id]} h</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

// Single series: gross pay per month.
export function PayPerMonthChart({ months }) {
  const data = months.map((m) => ({ label: formatMonthShort(m.month), pounds: m.grossPence / 100, pence: m.grossPence }));
  return (
    <>
      <div className="h-40" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={60} tickFormatter={(v) => `£${v}`} />
            <Tooltip
              cursor={{ fill: '#f1f5f9' }}
              content={({ active, payload, label }) =>
                active && payload?.length ? <TooltipBox title={label} rows={[['Gross', formatPence(payload[0].payload.pence)]]} /> : null
              }
            />
            <Bar dataKey="pounds" fill="#4338CA" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Gross pay per month</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th>{d.label}</th>
              <td>{formatPence(d.pence)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

// Pension: total paid in so far (stacked: yours, employer, tax relief) against the pot value.
// One £ axis for both, since they're the same measure.
export const PENSION_COLORS = { employeePence: '#4338CA', employerPence: '#0D9488', reliefPence: '#D97706', pot: '#0F172A' };
const PENSION_PARTS = [
  ['employeePence', 'You'],
  ['employerPence', 'Employer'],
  ['reliefPence', 'Tax relief'],
];

export function PensionChart({ series }) {
  const manyYears = series.length > 0 && series[0].month.slice(0, 4) !== series.at(-1).month.slice(0, 4);
  const data = series.map((m) => ({
    ...m,
    label: `${formatMonthShort(m.month.slice(0, 7))}${manyYears ? ` ${m.month.slice(2, 4)}` : ''}`,
    ...Object.fromEntries(PENSION_PARTS.map(([k]) => [`${k}_p`, m[k] / 100])),
    pot: m.potPence == null ? null : m.potPence / 100,
  }));
  return (
    <>
      <div className="h-56" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={8} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={60} tickFormatter={(v) => `£${v}`} />
            <Tooltip
              cursor={{ fill: '#f1f5f9' }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipBox
                    title={label}
                    rows={[
                      ...PENSION_PARTS.map(([k, name]) => [name, formatPence(payload[0].payload[k]), PENSION_COLORS[k]]),
                      ['Paid in', formatPence(payload[0].payload.paidInPence)],
                      ['Pot value', payload[0].payload.potPence == null ? '—' : formatPence(payload[0].payload.potPence), PENSION_COLORS.pot],
                    ]}
                  />
                ) : null
              }
            />
            {PENSION_PARTS.map(([k], i) => (
              <Bar
                key={k}
                dataKey={`${k}_p`}
                stackId="paid"
                fill={PENSION_COLORS[k]}
                stroke={SURFACE}
                strokeWidth={2}
                maxBarSize={24}
                radius={i === PENSION_PARTS.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
            <Line
              dataKey="pot"
              stroke={PENSION_COLORS.pot}
              strokeWidth={2}
              dot={{ r: 4, fill: PENSION_COLORS.pot, stroke: SURFACE, strokeWidth: 2 }}
              connectNulls
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Pension paid in and pot value by month</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>You</th>
            <th>Employer</th>
            <th>Tax relief</th>
            <th>Pot value</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.month}>
              <th>{d.label}</th>
              <td>{formatPence(d.employeePence)}</td>
              <td>{formatPence(d.employerPence)}</td>
              <td>{formatPence(d.reliefPence)}</td>
              <td>{d.potPence == null ? '—' : formatPence(d.potPence)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
