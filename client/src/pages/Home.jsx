import { lazy, Suspense, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CalendarCheck, Plus, TriangleAlert, Banknote, Info, BellRing, AlarmClock } from 'lucide-react';
import { useApi } from '../lib/useApi.js';
import { formatPence } from '../lib/money.js';
import { jobColor, todayISO } from '../lib/jobs.js';
import { formatHours, formatMonth, formatDayHeading, formatDayMonth } from '../lib/time.js';
import { PageLoader } from '../components/Loader.jsx';
import { ErrorBanner, JobDot } from '../components/ui.jsx';
import { Legend } from '../components/ChartLegend.jsx';

// Recharts is big: load it only when the dashboard shows charts.
const HoursPerWeekChart = lazy(() => import('../components/charts.jsx').then((m) => ({ default: m.HoursPerWeekChart })));
const PayPerMonthChart = lazy(() => import('../components/charts.jsx').then((m) => ({ default: m.PayPerMonthChart })));
const ChartSkeleton = ({ h = 'h-48' }) => <div className={`${h} animate-pulse rounded-xl bg-slate-100`} aria-hidden="true" />;
import { useShiftSheet } from '../shifts/ShiftSheetContext.jsx';

const PERIODS = [
  ['week', 'Week'],
  ['month', 'Month'],
  ['taxyear', 'Tax year'],
];

function periodLabel(p) {
  if (p.kind === 'week') return 'This week so far';
  if (p.kind === 'month') return `${formatMonth(p.start)} so far`;
  return `${p.label} so far`;
}

export default function Home() {
  const [params, setParams] = useSearchParams();
  const period = PERIODS.some(([k]) => k === params.get('period')) ? params.get('period') : 'month';
  const { data, error, loading, reload } = useApi(`/dashboard?period=${period}&date=${todayISO()}`);
  const pension = useApi('/pension/reminders');
  const { openAdd, changes } = useShiftSheet();

  useEffect(() => {
    if (changes) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes]);

  const jobsById = new Map((data?.jobs ?? []).map((j) => [j.id, j]));

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold">Hi there</h1>
          <Link to="/shift-mode" className="btn-secondary px-3 py-1.5 text-xs text-primary">
            <AlarmClock size={14} /> {localStorage.getItem('shiftsync.shiftMode') ? 'Back to shift' : 'Shift mode'}
          </Link>
        </div>
        {data?.hasAnyShifts && (
          <div role="radiogroup" aria-label="Period" className="flex rounded-full bg-slate-100 p-1">
            {PERIODS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={period === k}
                onClick={() => setParams(k === 'month' ? {} : { period: k })}
                className={`rounded-full px-4 py-1.5 text-sm font-medium ${period === k ? 'bg-surface-card text-primary shadow-sm' : 'text-slate-600'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      <ErrorBanner error={error} />
      {loading && !data && <PageLoader label="Adding up your pay…" />}

      {pension.data?.reminders.map((r) => (
        <div key={r.jobId} role="note" aria-label="Pension reminder" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-warning p-4 text-sm text-amber-800">
          <BellRing size={18} className="shrink-0" />
          <p className="min-w-0 flex-1">
            Time to update your {r.provider} pot value ({r.employer})
            {r.lastPot ? `: last one was ${formatPence(r.lastPot.valuePence)}.` : '.'}
          </p>
          <Link to="/pension" className="btn-secondary bg-white px-3 py-1.5 text-xs">
            Update
          </Link>
        </div>
      ))}

      {data && !data.hasAnyShifts && (
        <section className="card flex flex-col items-center px-6 py-10 text-center">
          <span className="mb-4 grid size-12 place-items-center rounded-full bg-primary-container text-primary">
            <CalendarCheck size={22} />
          </span>
          <h2 className="text-lg font-semibold">No shifts logged yet</h2>
          <p className="mt-1 max-w-xs text-sm text-slate-500">
            Log your first shift to see your hours, expected pay, and next payday forecast.
          </p>
          <button type="button" className="btn-primary mt-5 w-full max-w-xs" onClick={() => openAdd()}>
            <Plus size={16} /> Add your first shift
          </button>
        </section>
      )}

      {data?.hasAnyShifts && (
        <>
          {data.warnings.map((w) => (
            <div key={`${w.jobId}-${w.ratePence}`} role="note" aria-label="Minimum wage warning" className="flex gap-3 rounded-2xl border border-amber-200 bg-warning p-4 text-sm text-amber-800">
              <TriangleAlert size={18} className="mt-0.5 shrink-0" />
              <p>
                <strong>{w.employer}</strong> pays {formatPence(w.ratePence)}/h, below the {formatPence(w.minimumPence)} legal minimum
                for age {w.age}. Check your contract (apprentices can be paid less), or speak to ACAS.
              </p>
            </div>
          ))}

          <div className="grid gap-4 md:grid-cols-5">
            <section className="card md:col-span-3" aria-label="Pay so far">
              <p className="text-sm font-medium text-slate-500">{periodLabel({ ...data.period, label: data.taxYear.label })}</p>
              <p className="mt-1 text-4xl font-bold tracking-tight" data-testid="period-gross">
                {formatPence(data.period.grossPence)} <span className="text-base font-semibold text-slate-500">gross</span>
              </p>
              <p className="mt-1 text-sm text-slate-500" data-testid="period-hours">
                {formatHours(data.period.minutes)} logged across {data.period.jobCount} job{data.period.jobCount === 1 ? '' : 's'}
              </p>
              <TakeHome estimate={data.period.estimate} testId="period-takehome" />
            </section>

            <section className="card md:col-span-2" aria-label="Next payday">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">Next payday</p>
                <Banknote size={18} className="text-primary" />
              </div>
              {data.paydays.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No pay due yet from your logged shifts.</p>
              ) : (
                <ul className="mt-2 space-y-3">
                  {data.paydays.slice(0, 3).map((p, i) => {
                    const job = jobsById.get(p.jobId);
                    return (
                      <li key={`${p.jobId}-${p.payday}`} data-testid="payday">
                        <p className={`flex items-center gap-2 font-semibold ${i === 0 ? 'text-lg' : 'text-sm'}`}>
                          <JobDot color={jobColor(job)} /> {formatDayHeading(p.payday)} · {job?.employer}
                        </p>
                        <p className="text-sm text-slate-500">
                          about {formatPence(p.grossPence)} gross
                          {p.takeHomePence != null && ` · ${formatPence(p.takeHomePence)} take-home`}
                          <span className="block text-xs">for {formatDayMonth(p.periodStart)} – {formatDayMonth(p.periodEnd)}</span>
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className="grid gap-4 md:grid-cols-5">
            <section className="card space-y-3 md:col-span-3" aria-labelledby="hours-chart-title">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="hours-chart-title" className="font-semibold">Hours per week</h2>
                <Legend items={data.jobs} />
              </div>
              <Suspense fallback={<ChartSkeleton />}>
                <HoursPerWeekChart weeks={data.charts.weeks} jobs={data.jobs} />
              </Suspense>
            </section>

            <section className="card md:col-span-2" aria-label="Coming up">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Coming up</h2>
                <Link to="/shifts" className="text-xs font-semibold text-primary">
                  All shifts
                </Link>
              </div>
              {data.comingUp.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">No upcoming shifts logged.</p>
              ) : (
                <ul className="mt-2 divide-y divide-outline">
                  {data.comingUp.map((s) => {
                    const job = jobsById.get(s.jobId);
                    return (
                      <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div>
                          <p className="flex items-center gap-2 text-sm font-semibold">
                            <JobDot color={jobColor(job)} /> {formatDayHeading(s.date)} · {job?.employer}
                          </p>
                          <p className="pl-4 text-xs text-slate-500">
                            {s.start}–{s.end}
                          </p>
                        </div>
                        <span className="text-sm font-semibold">{formatHours(s.minutes)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className="grid gap-4 md:grid-cols-5">
            <section className="card space-y-3 md:col-span-3" aria-labelledby="pay-chart-title">
              <h2 id="pay-chart-title" className="font-semibold">Pay per month (gross)</h2>
              <Suspense fallback={<ChartSkeleton h="h-40" />}>
                <PayPerMonthChart months={data.charts.months} />
              </Suspense>
            </section>
            <section className="card md:col-span-2" aria-label="Tax year so far">
              <p className="text-sm font-medium text-slate-500">Tax year {data.taxYear.label} so far</p>
              <p className="mt-1 text-2xl font-bold" data-testid="taxyear-gross">
                {formatPence(data.taxYear.grossPence)} <span className="text-sm font-semibold text-slate-500">gross</span>
              </p>
              <p className="text-sm text-slate-500">{formatHours(data.taxYear.minutes)} worked since 6 April</p>
              <TakeHome estimate={data.taxYear.estimate} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}

// "about £1,074 take-home (estimate)", plus any job we couldn't estimate.
function TakeHome({ estimate, testId }) {
  return (
    <div className="mt-1 space-y-1">
      <p className="text-sm text-slate-500" data-testid={testId}>
        about {formatPence(estimate.takeHomePence)} take-home (estimate)
      </p>
      {estimate.problems.map((p) => (
        <p key={p.jobId} className="flex items-center gap-1.5 text-xs text-amber-700">
          <Info size={12} /> {p.employer}: {p.error}, so it isn't included.
        </p>
      ))}
    </div>
  );
}
