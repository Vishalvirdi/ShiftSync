import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { api } from '../lib/api.js';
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
