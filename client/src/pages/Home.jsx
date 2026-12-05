import { useEffect } from 'react';
import { Link } from 'react-router';
import { CalendarCheck, Plus } from 'lucide-react';
import { useApi } from '../lib/useApi.js';
import { formatPence } from '../lib/money.js';
import { todayISO } from '../lib/jobs.js';
import { addDays, weekStart, formatHours, formatWeekRange } from '../lib/time.js';
import { PageLoader } from '../components/Loader.jsx';
import { ErrorBanner } from '../components/ui.jsx';
import { useShiftSheet } from '../shifts/ShiftSheetContext.jsx';

export default function Home() {
  const monday = weekStart(todayISO());
  const { data, error, loading, reload } = useApi(`/shifts?from=${monday}&to=${addDays(monday, 6)}`);
  const { openAdd, changes } = useShiftSheet();

  useEffect(() => {
    if (changes) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Hi there</h1>
      <ErrorBanner error={error} />
      {loading && !data && <PageLoader />}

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
        <section className="card space-y-1">
          <p className="text-sm font-medium text-slate-500">This week · {formatWeekRange(monday)}</p>
          <p className="text-3xl font-bold tracking-tight" data-testid="week-gross">
            {formatPence(data.totals.grossPence)} <span className="text-base font-semibold text-slate-500">gross</span>
          </p>
          <p className="text-sm text-slate-500">
            {formatHours(data.totals.minutes)} logged across {data.shifts.length} shift{data.shifts.length === 1 ? '' : 's'}
          </p>
          <Link to="/shifts" className="inline-block pt-2 text-sm font-semibold text-primary">
            See all shifts
          </Link>
        </section>
      )}
    </div>
  );
}
