import { useState } from 'react';
import { Link } from 'react-router';
import { AlarmClock, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { describeTask } from '../shiftmode/schedule.js';
import { ErrorBanner, Field } from './ui.jsx';
import { PageLoader, Spinner } from './Loader.jsx';

const toMins = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// The Tasks tab on a job: alarms for Shift mode.
export default function TaskList({ jobId }) {
  const { data, error, loading, reload } = useApi(`/tasks?jobId=${jobId}`);
  const [adding, setAdding] = useState(false);

  if (loading) return <PageLoader label="Loading tasks…" />;
  if (error) return <ErrorBanner error={error} />;

  async function toggle(t) {
    await api(`/tasks/${t.id}`, { method: 'PATCH', body: { enabled: !t.enabled } });
    reload();
  }
  async function remove(t) {
    await api(`/tasks/${t.id}`, { method: 'DELETE' });
    reload();
  }

  return (
    <div className="space-y-4">
      {data.tasks.length === 0 ? (
        <div className="card text-sm text-slate-500">
          No task alarms yet. Add things like "10:30 Turn on the pan" or "every 2 h: check the fridge temperature", and Shift mode rings for each one.
        </div>
      ) : (
        <ul className="card divide-y divide-outline p-0" aria-label="Tasks">
          {data.tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className={`font-semibold ${t.enabled ? '' : 'text-slate-400'}`}>{t.label}</p>
                <p className="text-xs text-slate-500">{describeTask(t)}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={t.enabled}
                aria-label={`Alarm for ${t.label}`}
                onClick={() => toggle(t)}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${t.enabled ? 'bg-primary' : 'bg-slate-300'}`}
              >
                <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${t.enabled ? 'left-5.5' : 'left-0.5'}`} />
              </button>
              <button type="button" aria-label={`Delete ${t.label}`} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-error" onClick={() => remove(t)}>
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <TaskForm
          jobId={jobId}
          onDone={() => {
            setAdding(false);
            reload();
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button type="button" className="btn-secondary w-full text-primary" onClick={() => setAdding(true)}>
          <Plus size={16} /> Add task
        </button>
      )}
      <Link to="/shift-mode" className="btn-primary w-full">
        <AlarmClock size={16} /> Open Shift mode
      </Link>
    </div>
  );
}

function TaskForm({ jobId, onDone, onCancel }) {
  const [form, setForm] = useState({ label: '', kind: 'at', at: '10:30', after: '15', repeat: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    const errs = {};
    const atMins = form.kind === 'at' ? toMins(form.at) : null;
    const afterMins = form.kind === 'after' ? Number(form.after) : null;
    const repeatMins = form.repeat === '' ? null : Number(form.repeat);
    if (!form.label.trim()) errs.label = 'Required';
    if (form.kind === 'at' && atMins == null) errs.atMins = 'Pick a time';
    if (form.kind === 'after' && !(Number.isInteger(afterMins) && afterMins >= 0)) errs.afterMins = 'Whole minutes, like 15';
    if (repeatMins != null && !(Number.isInteger(repeatMins) && repeatMins >= 5)) errs.repeatMins = 'Whole minutes, 5 or more';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      await api('/tasks', { method: 'POST', body: { jobId, label: form.label, atMins, afterMins, repeatMins } });
      onDone();
    } catch (err) {
      setErrors(err.fieldErrors || {});
      if (!err.details?.length) setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4" noValidate aria-label="Add task">
      <ErrorBanner error={error} />
      <Field label="Task" htmlFor="taskLabel" error={errors.label}>
        <input id="taskLabel" className="input" placeholder="Turn on the pan" value={form.label} onChange={set('label')} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">When</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="kind" value="at" checked={form.kind === 'at'} onChange={set('kind')} /> At a time
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="kind" value="after" checked={form.kind === 'after'} onChange={set('kind')} /> After the shift starts
          </label>
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        {form.kind === 'at' ? (
          <Field label="Time" htmlFor="taskAt" error={errors.atMins}>
            <input id="taskAt" type="time" className="input" value={form.at} onChange={set('at')} />
          </Field>
        ) : (
          <Field label="Minutes after start" htmlFor="taskAfter" error={errors.afterMins}>
            <input id="taskAfter" inputMode="numeric" className="input" value={form.after} onChange={set('after')} />
          </Field>
        )}
        <Field label="Repeat every (minutes)" htmlFor="taskRepeat" error={errors.repeatMins} hint="Leave empty for once">
          <input id="taskRepeat" inputMode="numeric" placeholder="120" className="input" value={form.repeat} onChange={set('repeat')} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy && <Spinner />} Save task
        </button>
      </div>
    </form>
  );
}
