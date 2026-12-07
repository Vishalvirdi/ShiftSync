import { useState } from 'react';
import { CalendarSync, Check, ChevronRight, Copy, Download, Landmark, LogOut, PiggyBank, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import { useApi } from '../lib/useApi.js';
import { formatDate } from '../lib/jobs.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { api, ApiError } from '../lib/api.js';
import { WEEKDAYS } from '../lib/time.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { Field } from '../components/ui.jsx';
import { Spinner } from '../components/Loader.jsx';

export default function More() {
  const { user, logout, refresh } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function doLogout() {
    setBusy(true);
    try {
      await logout(); // reloads to /login
    } catch {
      setBusy(false);
    }
  }

  async function setWeekStart(e) {
    setSaving(true);
    setSaved(false);
    try {
      await api('/auth/me', { method: 'PATCH', body: { weekStartDay: Number(e.target.value) } });
      await refresh();
      setSaved(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold">More</h1>
      <section className="card space-y-1">
        <p className="text-xs text-slate-500">Logged in as</p>
        <p className="font-semibold">{user.email}</p>
      </section>

      <Link to="/pension" className="card flex items-center gap-3 hover:bg-slate-50">
        <span className="grid size-10 place-items-center rounded-full bg-primary-container text-primary">
          <PiggyBank size={18} />
        </span>
        <span className="flex-1">
          <span className="block font-semibold">Pension</span>
          <span className="block text-sm text-slate-500">Paid in from payslips and your pot value</span>
        </span>
        <ChevronRight size={18} className="text-slate-400" />
      </Link>

      <Link to="/tax-check" className="card flex items-center gap-3 hover:bg-slate-50">
        <span className="grid size-10 place-items-center rounded-full bg-primary-container text-primary">
          <Landmark size={18} />
        </span>
        <span className="flex-1">
          <span className="block font-semibold">Tax year check</span>
          <span className="block text-sm text-slate-500">HMRC's pay figures against your payslips</span>
        </span>
        <ChevronRight size={18} className="text-slate-400" />
      </Link>

      <section className="card space-y-3" aria-labelledby="settings-title">
        <h2 id="settings-title" className="font-semibold">
          Settings
        </h2>
        <Field label="Week starts on" htmlFor="weekStartDay" hint="Used for weekly totals and the Shifts week view. Overtime always counts Monday to Sunday.">
          <div className="flex items-center gap-3">
            <select id="weekStartDay" className="input" value={user.weekStartDay ?? 1} onChange={setWeekStart} disabled={saving}>
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
            {saving && <Spinner className="text-primary" />}
            {saved && !saving && (
              <span role="status" className="text-xs font-medium text-green-700">
                Saved
              </span>
            )}
          </div>
        </Field>
      </section>

      <CalendarFeed />

      <YourData />

      <button type="button" className="btn-secondary w-full text-error" onClick={() => setConfirming(true)}>
        <LogOut size={16} /> Log out
      </button>

      <ConfirmDialog
        open={confirming}
        icon={LogOut}
        danger
        title="Log out of ShiftSync?"
        message="You'll need your email and password to log back in."
        confirmLabel="Yes, log out"
        busyLabel="Logging out…"
        busy={busy}
        onConfirm={doLogout}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

// Private calendar link (ICS) for upcoming shifts. Only a hash is stored, so the link is shown once.
function CalendarFeed() {
  const { data, loading, setData } = useApi('/calendar');
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);

  async function newLink() {
    setBusy(true);
    try {
      const res = await api('/calendar', { method: 'POST' });
      setData({ enabled: true, createdAt: res.createdAt });
      setUrl(res.url);
      setCopied(false);
      setConfirmNew(false);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      await api('/calendar', { method: 'DELETE' });
      setData({ enabled: false, createdAt: null });
      setUrl(null);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      /* clipboard blocked: the link is still selectable */
    }
  }

  return (
    <section className="card space-y-3" aria-labelledby="calendar-title">
      <div className="flex items-start gap-3">
        <CalendarSync size={20} className="mt-0.5 shrink-0 text-primary" />
        <div className="space-y-1">
          <h2 id="calendar-title" className="font-semibold">
            Calendar feed
          </h2>
          <p className="text-sm text-slate-500">
            Show your shifts in Google Calendar, Apple Calendar or Outlook. Anyone with the link can see your shift times, so keep it private.
          </p>
        </div>
      </div>

      {loading ? (
        <Spinner className="text-primary" />
      ) : url ? (
        <div className="space-y-2">
          <label htmlFor="icsUrl" className="text-xs font-medium text-slate-500">
            Your link (copy it now, it won't be shown again)
          </label>
          <div className="flex gap-2">
            <input id="icsUrl" readOnly className="input font-mono text-xs" value={url} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn-secondary shrink-0" onClick={copy}>
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-xs text-slate-500">In your calendar app, choose "Subscribe" or "Add from URL" and paste it.</p>
        </div>
      ) : data?.enabled ? (
        <p className="text-sm" data-testid="calendar-status">
          Link active since {formatDate(String(data.createdAt).slice(0, 10))}.
        </p>
      ) : (
        <p className="text-sm text-slate-500" data-testid="calendar-status">
          No link yet.
        </p>
      )}

      {!loading && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => (data?.enabled ? setConfirmNew(true) : newLink())}>
            {busy ? <Spinner /> : <RefreshCw size={16} />} {data?.enabled ? 'Get a new link' : 'Get calendar link'}
          </button>
          {data?.enabled && (
            <button type="button" className="btn-secondary text-error" disabled={busy} onClick={turnOff}>
              Turn off
            </button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmNew}
        icon={RefreshCw}
        title="Get a new calendar link?"
        message="Your old link stops working straight away. You'll need to add the new one to your calendar app."
        confirmLabel="Get new link"
        busyLabel="Creating…"
        busy={busy}
        onConfirm={newLink}
        onCancel={() => setConfirmNew(false)}
      />
    </section>
  );
}

// Download everything as a ZIP, or delete the account and everything in it.
function YourData() {
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setDeleting(false);
    setPassword('');
    setError(null);
  }

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    try {
      await api('/account', { method: 'DELETE', body: { password } });
      window.location.assign('/login?deleted=1'); // full reload: nothing of the old account stays in memory
    } catch (err) {
      setError(err instanceof ApiError ? err.fieldErrors.password || err.message : 'Something went wrong');
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-3" aria-labelledby="data-title">
      <div className="flex items-start gap-3">
        <ShieldCheck size={20} className="mt-0.5 shrink-0 text-primary" />
        <div className="space-y-1">
          <h2 id="data-title" className="font-semibold">
            Your data
          </h2>
          <p className="text-sm text-slate-500">
            A ZIP of your payslip files plus your jobs, pay rates, shifts, payslip figures and pension as spreadsheets (CSV).
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href="/api/account/export" download className="btn-primary">
          <Download size={16} /> Download everything
        </a>
        <button type="button" className="btn-secondary text-error" onClick={() => setDeleting(true)}>
          <Trash2 size={16} /> Delete account
        </button>
      </div>

      <ConfirmDialog
        open={deleting}
        icon={Trash2}
        danger
        title="Delete your account?"
        message="This deletes your jobs, shifts, payslips and their files, pension records and HMRC connection. It can't be undone. Download everything first if you want a copy."
        confirmLabel="Delete everything"
        busyLabel="Deleting…"
        busy={busy}
        onConfirm={deleteAccount}
        onCancel={close}
      >
        <Field label="Your password" htmlFor="deletePassword" error={error}>
          <input
            id="deletePassword"
            type="password"
            autoComplete="current-password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && password && !busy) deleteAccount();
            }}
          />
        </Field>
      </ConfirmDialog>
    </section>
  );
}
