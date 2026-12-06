import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AlarmClock, BellRing, CalendarPlus, Check, Clock3, Play, Square, Sun, TriangleAlert } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { jobColor } from '../lib/jobs.js';
import { ErrorBanner, Field, JobDot } from '../components/ui.jsx';
import { PageLoader } from '../components/Loader.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import {
  taskOccurrences, dueAlarms, nextAlarm, missedAlarms, markDone, snooze, emptyAlarmState, shiftFromTimes, SNOOZE_MINS,
} from '../shiftmode/schedule.js';
import { tasksIcs, downloadIcs } from '../shiftmode/ics.js';
import { AlarmSound, useWakeLock, useWasHidden } from '../shiftmode/device.js';
import { useShiftSheet } from '../shifts/ShiftSheetContext.jsx';

// A running shift survives a reload (or the browser killing the tab) in localStorage.
const STORE = 'shiftsync.shiftMode';
const loadActive = () => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE));
    return v?.jobId && Number.isFinite(v.startedAt) ? v : null;
  } catch {
    return null;
  }
};
const saveActive = (v) => (v ? localStorage.setItem(STORE, JSON.stringify(v)) : localStorage.removeItem(STORE));

const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const clockFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const hhmm = (ms) => timeFmt.format(new Date(ms));

function countdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
const duration = (ms) => {
  const m = Math.floor(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

// Ticks every second (Playwright's page.clock drives this in tests).
function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export default function ShiftMode() {
  const jobs = useApi('/jobs');
  const tasks = useApi('/tasks');
  const [active, setActive] = useState(loadActive);
  const sound = useRef(null);
  sound.current ??= new AlarmSound();

  useEffect(() => saveActive(active), [active]);
  useEffect(() => () => sound.current.stop(), []);

  if (jobs.loading || tasks.loading) return <PageLoader label="Getting shift mode ready…" />;
  if (jobs.error || tasks.error) return <ErrorBanner error={jobs.error || tasks.error} />;
  const current = jobs.data.jobs.filter((j) => j.status === 'CURRENT');
  const tasksFor = (jobId) => tasks.data.tasks.filter((t) => t.jobId === jobId);

  if (active) {
    const job = jobs.data.jobs.find((j) => j.id === active.jobId);
    if (!job) {
      return (
        <div className="card mx-auto max-w-xl space-y-3 text-sm">
          <p>The job for this shift was deleted.</p>
          <button type="button" className="btn-secondary" onClick={() => setActive(null)}>
            Stop shift mode
          </button>
        </div>
      );
    }
    return <Running job={job} tasks={tasksFor(job.id)} active={active} setActive={setActive} sound={sound.current} />;
  }
  return (
    <Ready
      jobs={current}
      tasksFor={tasksFor}
      onStart={(jobId) => {
        sound.current.unlock(); // this tap is what lets the alarm make a sound later
        setActive({ jobId, startedAt: Date.now(), alarms: emptyAlarmState() });
      }}
    />
  );
}

function JobChips({ jobs, value, onChange }) {
  return (
    <div role="radiogroup" aria-label="Job" className="flex flex-wrap gap-2">
      {jobs.map((j) => (
        <button
          key={j.id}
          type="button"
          role="radio"
          aria-checked={value === j.id}
          onClick={() => onChange(j.id)}
          className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium ${
            value === j.id ? 'border-primary bg-primary-container text-primary' : 'border-outline bg-surface-card text-slate-700'
          }`}
        >
          <JobDot color={jobColor(j)} /> {j.employer}
        </button>
      ))}
    </div>
  );
}

function Ready({ jobs, tasksFor, onStart }) {
  const [jobId, setJobId] = useState(jobs[0]?.id ?? '');
  const now = useNow(true);
  const job = jobs.find((j) => j.id === jobId);
  const list = job ? tasksFor(job.id) : [];
  const preview = useMemo(() => taskOccurrences(list, now).slice(0, 8), [list, Math.floor(now / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!jobs.length) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <h1 className="text-2xl font-semibold">Shift mode</h1>
        <div className="card text-sm">
          Add a job first.{' '}
          <Link to="/jobs/new" className="font-semibold text-primary">
            Add a job
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Shift mode</h1>
        <p className="mt-1 text-sm text-slate-500">Keeps the screen on and rings loudly at each task. Your shift is saved when you end it.</p>
      </header>

      <section className="card space-y-4">
        <JobChips jobs={jobs} value={jobId} onChange={setJobId} />
        <div>
          <h2 className="mb-2 text-sm font-semibold text-slate-700">If you start now</h2>
          {preview.length === 0 ? (
            <p className="text-sm text-slate-500">
              No task alarms for this job.{' '}
              <Link to={`/jobs/${jobId}?tab=Tasks`} className="font-medium text-primary">
                Add tasks
              </Link>
            </p>
          ) : (
            <ul className="divide-y divide-outline text-sm" aria-label="Task alarms">
              {preview.map((o) => (
                <li key={o.key} className="flex justify-between gap-3 py-2">
                  <span>{o.label}</span>
                  <span className="font-semibold tabular-nums">{hhmm(o.atMs)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="button" className="btn-primary w-full py-4 text-lg" onClick={() => onStart(jobId)}>
          <Play size={20} /> Start shift
        </button>
        {preview.length > 0 && (
          <button
            type="button"
            className="btn-secondary w-full"
            onClick={() => downloadIcs(tasksIcs(taskOccurrences(list, Date.now()), job.employer), 'shift-tasks.ics')}
          >
            <CalendarPlus size={16} /> Add today's tasks to my calendar
          </button>
        )}
      </section>

      <p className="flex gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
        <Sun size={14} className="mt-0.5 shrink-0" />
        Alarms only ring while ShiftSync is open on screen. If you lock the phone or switch apps they stop, so add the tasks to your
        calendar as a backup. iPhones can't vibrate from a web app.
      </p>
    </div>
  );
}

function Running({ job, tasks, active, setActive, sound }) {
  const navigate = useNavigate();
  const { changed } = useShiftSheet();
  const now = useNow(true);
  const wake = useWakeLock(true);
  const [wasHidden, clearHidden] = useWasHidden(true);
  const [ending, setEnding] = useState(false);
  const [breakMins, setBreakMins] = useState(String(job.usualShift?.breakMins ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const occurrences = useMemo(() => taskOccurrences(tasks, active.startedAt), [tasks, active.startedAt]);
  const due = dueAlarms(occurrences, active.alarms, now);
  const ringing = due[0] ?? null;
  const next = nextAlarm(occurrences, active.alarms, now);
  const missed = missedAlarms(occurrences, active.alarms, now);

  // Ring while anything is due; stop as soon as it's handled.
  useEffect(() => {
    if (ringing) sound.start();
    else sound.stop();
  }, [ringing?.key, sound]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (alarms) => setActive({ ...active, alarms });
  const shift = shiftFromTimes(active.startedAt, now, Number(breakMins) || 0);

  async function endShift() {
    const mins = Number(breakMins);
    if (!Number.isInteger(mins) || mins < 0) return setError({ message: 'Break must be whole minutes' });
    if (shift.minutes < 1) return setError({ message: 'The shift is under a minute long, so there is nothing to save.' });
    if (shift.minutes >= 24 * 60) return setError({ message: 'Shifts can be up to 24 hours. Add this one from the Shifts page instead.' });
    setSaving(true);
    setError(null);
    try {
      const { start, end, date } = shift;
      await api('/shifts', { method: 'POST', body: { jobId: job.id, date, start, end, breakMins: mins, source: 'SHIFT_MODE' } });
      sound.stop();
      setActive(null);
      changed();
      navigate(`/shifts?week=${date}`);
    } catch (err) {
      setError(err.fieldErrors && Object.values(err.fieldErrors)[0] ? { message: Object.values(err.fieldErrors)[0] } : err);
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <JobDot color={jobColor(job)} className="size-2.5" /> {job.employer}
        </h1>
        <span className="rounded-full bg-primary-container px-3 py-1 text-xs font-semibold text-primary">On shift</span>
      </header>

      <section className="card py-8 text-center" aria-label="Clock">
        <p className="text-6xl font-bold tabular-nums tracking-tight sm:text-7xl" data-testid="shift-clock">
          {clockFmt.format(new Date(now))}
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Started {hhmm(active.startedAt)} · {duration(now - active.startedAt)}
        </p>
      </section>

      {wake !== 'on' && (
        <p role="note" className="flex gap-2 rounded-xl bg-warning p-3 text-sm text-amber-800">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          {wake === 'unsupported'
            ? "This browser can't keep the screen on. Set your screen lock to 'Never' during the shift, or alarms may not ring."
            : 'The screen can turn off again. Tap anywhere to keep it on, and keep ShiftSync open.'}
        </p>
      )}
      {wasHidden && (
        <p role="note" className="flex items-start gap-2 rounded-xl bg-warning p-3 text-sm text-amber-800">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">ShiftSync was in the background. Alarms can't ring while the phone is locked or you're in another app.</span>
          <button type="button" className="text-xs font-semibold underline" onClick={clearHidden}>
            OK
          </button>
        </p>
      )}

      <section className="card space-y-1" aria-label="Next task">
        <p className="text-xs font-medium text-slate-500">Next task</p>
        {next ? (
          <>
            <p className="text-lg font-semibold">
              {hhmm(next.ringMs)} · {next.label}
            </p>
            <p className="text-sm text-slate-500">
              in <span className="font-semibold tabular-nums text-slate-900" data-testid="countdown">{countdown(next.ringMs - now)}</span>
            </p>
          </>
        ) : (
          <p className="text-sm text-slate-500">No more task alarms this shift.</p>
        )}
        {missed.length > 0 && (
          <p className="pt-1 text-xs text-amber-700">
            Missed while the screen was off: {missed.map((m) => `${hhmm(m.atMs)} ${m.label}`).join(', ')}
          </p>
        )}
      </section>

      <button type="button" className="btn-secondary w-full py-3 text-error" onClick={() => setEnding(true)}>
        <Square size={16} /> End shift
      </button>
      <button
        type="button"
        className="btn-secondary w-full"
        disabled={!occurrences.length}
        onClick={() => downloadIcs(tasksIcs(occurrences.filter((o) => o.atMs > Date.now()), job.employer), 'shift-tasks.ics')}
      >
        <CalendarPlus size={16} /> Add today's tasks to my calendar
      </button>

      <ConfirmDialog
        open={ending}
        icon={Clock3}
        title="End your shift?"
        message={`${hhmm(active.startedAt)} – ${hhmm(now)} (${duration(now - active.startedAt)}) at ${job.employer}. It's saved to your shifts.`}
        confirmLabel="End and save shift"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={endShift}
        onCancel={() => {
          setEnding(false);
          setError(null);
        }}
      >
        <div className="space-y-2">
          <ErrorBanner error={error} />
          <Field label="Unpaid break (minutes)" htmlFor="endBreak">
            <input id="endBreak" inputMode="numeric" className="input" value={breakMins} onChange={(e) => setBreakMins(e.target.value)} />
          </Field>
        </div>
      </ConfirmDialog>

      {ringing && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Task alarm"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-8 bg-primary p-6 text-center text-white"
        >
          <BellRing size={56} className="animate-soft-pulse" />
          <div className="space-y-2">
            <p className="text-5xl font-bold tabular-nums">{hhmm(ringing.ringMs)}</p>
            <p className="text-3xl font-semibold">{ringing.label}</p>
            {due.length > 1 && <p className="text-sm opacity-80">+{due.length - 1} more</p>}
          </div>
          <div className="flex w-full max-w-sm flex-col gap-3">
            <button type="button" autoFocus className="rounded-2xl bg-white py-5 text-xl font-bold text-primary" onClick={() => update(markDone(active.alarms, ringing.key))}>
              <Check size={22} className="mr-2 inline" /> Done
            </button>
            <button type="button" className="rounded-2xl border-2 border-white/70 py-4 text-lg font-semibold" onClick={() => update(snooze(active.alarms, ringing.key, Date.now()))}>
              <AlarmClock size={20} className="mr-2 inline" /> Snooze {SNOOZE_MINS} min
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

