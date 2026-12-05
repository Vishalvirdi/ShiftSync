import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { X, Minus, Plus, Moon, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { formatPence } from '../lib/money.js';
import { jobColor, todayISO } from '../lib/jobs.js';
import { formatHours, isNight } from '../lib/time.js';
import { Field, JobDot, ErrorBanner } from '../components/ui.jsx';
import { Spinner } from '../components/Loader.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

const DEFAULTS = { start: '09:00', end: '17:00', breakMins: 0 };
const BREAK_STEP = 5;

// Add or edit a shift: a bottom sheet on phones, a centred panel on desktop.
export default function ShiftSheet({ shift, date, jobId, onClose, onSaved }) {
  const isEdit = !!shift;
  const ref = useRef(null);
  const { data } = useApi('/jobs');
  const jobs = (data?.jobs ?? []).filter((j) => j.status === 'CURRENT' || j.id === shift?.jobId);

  const [form, setForm] = useState(() =>
    shift
      ? { jobId: shift.jobId, date: shift.date, start: shift.start, end: shift.end, breakMins: shift.breakMins, notes: shift.notes ?? '' }
      : { jobId: jobId ?? '', date: date ?? todayISO(), ...DEFAULTS, notes: '' },
  );
  const [timesTouched, setTimesTouched] = useState(isEdit);
  const [estimate, setEstimate] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    ref.current.showModal();
  }, []);

  // Pick the first job by default, with its usual times.
  useEffect(() => {
    if (!form.jobId && jobs.length) pickJob(jobs[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs.length]);

  function pickJob(id) {
    const usual = jobs.find((j) => j.id === id)?.usualShift;
    setForm((f) => ({ ...f, jobId: id, ...(!timesTouched && usual ? usual : {}) }));
  }

  const set = (k, v) => {
    if (k === 'start' || k === 'end' || k === 'breakMins') setTimesTouched(true);
    setForm((f) => ({ ...f, [k]: v }));
  };

  // Live estimate from the server's pay maths (debounced).
  useEffect(() => {
    if (!form.jobId || !form.date || !form.start || !form.end) return setEstimate(null);
    const t = setTimeout(async () => {
      try {
        const body = { jobId: form.jobId, date: form.date, start: form.start, end: form.end, breakMins: form.breakMins };
        setEstimate(await api('/shifts/preview', { method: 'POST', body: isEdit ? { ...body, ignoreId: shift.id } : body }));
      } catch (err) {
        setEstimate({ error: err.details?.[0]?.message || err.message });
      }
    }, 250);
    return () => clearTimeout(t);
  }, [form.jobId, form.date, form.start, form.end, form.breakMins, isEdit, shift?.id]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      const body = { ...form, notes: form.notes.trim() || null };
      await api(isEdit ? `/shifts/${shift.id}` : '/shifts', { method: isEdit ? 'PATCH' : 'POST', body });
      onSaved();
      onClose();
    } catch (err) {
      setErrors(err.fieldErrors || {});
      if (!err.details?.length) setError(err);
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/shifts/${shift.id}`, { method: 'DELETE' });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  const night = isNight(form.start, form.end);

  return (
    <dialog
      ref={ref}
      aria-labelledby="shift-sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => e.target === ref.current && !busy && onClose()}
      className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-3xl bg-surface-card p-0 shadow-2xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm open:animate-sheet-up md:inset-0 md:m-auto md:h-fit md:max-w-md md:rounded-2xl"
    >
      <form onSubmit={save} noValidate className="space-y-5 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto -mt-2 h-1 w-10 rounded-full bg-slate-200 md:hidden" aria-hidden="true" />
        <header className="flex items-center justify-between">
          <h2 id="shift-sheet-title" className="text-lg font-semibold">
            {isEdit ? 'Edit shift' : 'Add shift'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="btn-secondary p-2">
            <X size={16} />
          </button>
        </header>

        {data && jobs.length === 0 ? (
          <div className="rounded-xl bg-primary-container/60 p-4 text-sm">
            Add a job first, so ShiftSync knows your pay rate.{' '}
            <Link to="/jobs/new" onClick={onClose} className="font-semibold text-primary">
              Add a job
            </Link>
          </div>
        ) : (
          <>
            <ErrorBanner error={error} />

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">Workplace</legend>
              <div role="radiogroup" aria-label="Workplace" className="flex flex-wrap gap-2">
                {jobs.map((j) => {
                  const selected = form.jobId === j.id;
                  return (
                    <button
                      key={j.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => pickJob(j.id)}
                      className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium ${
                        selected ? 'border-primary bg-primary-container text-primary' : 'border-outline bg-surface-card text-slate-700'
                      }`}
                    >
                      <JobDot color={jobColor(j)} /> {j.employer}
                    </button>
                  );
                })}
              </div>
              {errors.jobId && <p className="text-xs font-medium text-error">{errors.jobId}</p>}
            </fieldset>

            <Field label="Date" htmlFor="shift-date" error={errors.date}>
              <input id="shift-date" type="date" className="input" value={form.date} onChange={(e) => set('date', e.target.value)} aria-invalid={!!errors.date} />
            </Field>

            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start time" htmlFor="shift-start" error={errors.start}>
                  <input id="shift-start" type="time" className="input" value={form.start} onChange={(e) => set('start', e.target.value)} />
                </Field>
                <Field label="End time" htmlFor="shift-end" error={errors.end}>
                  <input id="shift-end" type="time" className="input" value={form.end} onChange={(e) => set('end', e.target.value)} />
                </Field>
              </div>
              {night && (
                <p className="flex items-center gap-1.5 text-xs font-medium text-primary">
                  <Moon size={13} /> Night shift — ends next day
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-slate-700" id="break-label">
                  Unpaid break
                </p>
                <p className="text-xs text-slate-500">Deducted from paid hours</p>
              </div>
              <div className="flex items-center gap-2" role="group" aria-labelledby="break-label">
                <button type="button" aria-label="Less break" className="btn-secondary p-2" onClick={() => set('breakMins', Math.max(0, form.breakMins - BREAK_STEP))}>
                  <Minus size={16} />
                </button>
                <span className="w-16 text-center text-sm font-semibold" data-testid="break-value" aria-live="polite">
                  {form.breakMins} min
                </span>
                <button type="button" aria-label="More break" className="btn-secondary p-2" onClick={() => set('breakMins', Math.min(600, form.breakMins + BREAK_STEP))}>
                  <Plus size={16} />
                </button>
              </div>
            </div>
            {errors.breakMins && <p className="-mt-3 text-xs font-medium text-error">{errors.breakMins}</p>}

            <Field label="Notes (optional)" htmlFor="shift-notes" error={errors.notes}>
              <input id="shift-notes" className="input" placeholder="e.g. Covered morning rush" maxLength={500} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
            </Field>

            <div className="flex items-center justify-between border-t border-outline pt-4">
              <span className="text-sm text-slate-500">Estimated pay</span>
              <span className="text-right text-lg font-semibold" data-testid="estimate">
                {estimate?.error ? (
                  <span className="text-sm font-medium text-error">{estimate.error}</span>
                ) : estimate ? (
                  `${formatHours(estimate.minutes)} · ${formatPence(estimate.grossPence)}`
                ) : (
                  '—'
                )}
              </span>
            </div>

            <button type="submit" className="btn-primary w-full py-3" disabled={busy || !form.jobId}>
              {busy ? (
                <>
                  <Spinner /> Saving…
                </>
              ) : (
                'Save shift'
              )}
            </button>
            {isEdit && (
              <button type="button" className="btn-secondary w-full text-error" onClick={() => setConfirmDelete(true)} disabled={busy}>
                <Trash2 size={16} /> Delete shift
              </button>
            )}
          </>
        )}
      </form>

      <ConfirmDialog
        open={confirmDelete}
        icon={Trash2}
        danger
        title="Delete this shift?"
        message="Its hours and pay come off your totals. This can't be undone."
        confirmLabel="Yes, delete"
        busyLabel="Deleting…"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </dialog>
  );
}
