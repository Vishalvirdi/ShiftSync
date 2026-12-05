import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, CalendarPlus, Copy, Moon, Plus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { formatPence } from '../lib/money.js';
import { jobColor, todayISO } from '../lib/jobs.js';
import { addDays, weekStart, formatWeekRange, formatDayHeading, formatHours } from '../lib/time.js';
import { JobDot, ErrorBanner } from '../components/ui.jsx';
import { PageLoader } from '../components/Loader.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { useShiftSheet } from '../shifts/ShiftSheetContext.jsx';
import { useAuth } from '../auth/AuthContext.jsx';

export default function Shifts() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const startDay = user.weekStartDay ?? 1;
  const thisWeek = weekStart(todayISO(), startDay);
  const monday = weekStart(params.get('week') || thisWeek, startDay); // first day of the shown week
  const sunday = addDays(monday, 6);
  const goTo = (w) => setParams(w === thisWeek ? {} : { week: w });

  const { openAdd, openEdit, changes, changed } = useShiftSheet();
  const { data, error, loading, reload } = useApi(`/shifts?from=${monday}&to=${sunday}`);
  const jobs = useApi('/jobs');

  useEffect(() => {
    if (changes) {
      reload();
      jobs.reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes]);

  const [copyOpen, setCopyOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const [notice, setNotice] = useState(null);

  async function copyLastWeek() {
    setCopying(true);
    try {
      const r = await api('/shifts/copy-week', { method: 'POST', body: { from: addDays(monday, -7), to: monday } });
      setNotice(
        `Copied ${r.copied} shift${r.copied === 1 ? '' : 's'}` +
          (r.skipped ? `. ${r.skipped} skipped because they clashed or fell outside a job's dates.` : '.'),
      );
      changed();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setCopying(false);
      setCopyOpen(false);
    }
  }

  const byId = new Map((jobs.data?.jobs ?? []).map((j) => [j.id, j]));
  const shifts = data?.shifts ?? [];
  const days = [...new Set(shifts.map((s) => s.date))];
  const addDate = monday <= todayISO() && todayISO() <= sunday ? todayISO() : monday;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Shifts</h1>
        <button type="button" onClick={() => setCopyOpen(true)} className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <Copy size={15} /> Copy last week
        </button>
      </header>

      <div className="card flex items-center justify-between px-2 py-2">
        <button type="button" aria-label="Previous week" className="rounded-lg p-2 hover:bg-slate-100" onClick={() => goTo(addDays(monday, -7))}>
          <ChevronLeft size={18} />
        </button>
        <div className="text-center">
          <p className="font-semibold" data-testid="week-range">
            {formatWeekRange(monday)}
          </p>
          {monday !== thisWeek && (
            <button type="button" className="text-xs font-medium text-primary" onClick={() => goTo(thisWeek)}>
              Back to this week
            </button>
          )}
        </div>
        <button type="button" aria-label="Next week" className="rounded-lg p-2 hover:bg-slate-100" onClick={() => goTo(addDays(monday, 7))}>
          <ChevronRight size={18} />
        </button>
      </div>

      {notice && (
        <p role="status" className="rounded-xl bg-primary-container/60 px-4 py-3 text-sm font-medium text-primary">
          {notice}
        </p>
      )}
      <ErrorBanner error={error} />
      {loading && !data && <PageLoader label="Loading shifts…" />}

      {data && shifts.length === 0 && (
        <section className="card flex flex-col items-center px-6 py-10 text-center">
          <span className="mb-4 grid size-12 place-items-center rounded-full bg-primary-container text-primary">
            <CalendarPlus size={22} />
          </span>
          <h2 className="text-lg font-semibold">No shifts this week</h2>
          <p className="mt-1 max-w-xs text-sm text-slate-500">Add a shift, or copy last week's rota.</p>
          <button type="button" className="btn-primary mt-5 w-full max-w-xs" onClick={() => openAdd({ date: addDate })}>
            <Plus size={16} /> Add shift
          </button>
        </section>
      )}

      {days.map((d) => (
        <section key={d} className="space-y-2" aria-label={formatDayHeading(d)}>
          <h2 className="text-xs font-semibold text-slate-500">{formatDayHeading(d)}</h2>
          {shifts
            .filter((s) => s.date === d)
            .map((s) => {
              const job = byId.get(s.jobId);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openEdit(s)}
                  className="card flex w-full items-center justify-between gap-3 text-left hover:border-outline-strong"
                  aria-label={`${job?.employer ?? 'Shift'} ${s.start} to ${s.end}`}
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-semibold">
                      <JobDot color={jobColor(job)} /> <span className="truncate">{job?.employer}</span>
                      {s.nightShift && <Moon size={13} className="text-primary" aria-label="Night shift" />}
                    </p>
                    <p className="text-sm text-slate-500">
                      {s.start}–{s.end}
                      {s.breakMins ? ` · ${s.breakMins} min break` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold">{formatHours(s.minutes)}</p>
                    <p className="text-sm text-slate-500">{formatPence(s.grossPence)}</p>
                  </div>
                </button>
              );
            })}
        </section>
      ))}

      {shifts.length > 0 && (
        <div className="card flex items-center justify-between bg-primary-container/40">
          <span className="text-sm font-medium text-slate-600">Week total</span>
          <span className="font-semibold" data-testid="week-total">
            {formatHours(data.totals.minutes)} · {formatPence(data.totals.grossPence)}
          </span>
        </div>
      )}

      <ConfirmDialog
        open={copyOpen}
        icon={Copy}
        title="Copy last week's shifts?"
        message={`Shifts from ${formatWeekRange(addDays(monday, -7))} are copied into ${formatWeekRange(monday)}. Any that clash with shifts already here are skipped.`}
        confirmLabel="Copy shifts"
        busyLabel="Copying…"
        busy={copying}
        onConfirm={copyLastWeek}
        onCancel={() => setCopyOpen(false)}
      />
    </div>
  );
}
