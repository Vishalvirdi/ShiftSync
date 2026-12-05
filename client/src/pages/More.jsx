import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

export default function More() {
  const { user, logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function doLogout() {
    setBusy(true);
    try {
      await logout(); // reloads to /login
    } catch {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold">More</h1>
      <section className="card space-y-1">
        <p className="text-xs text-slate-500">Logged in as</p>
        <p className="font-semibold">{user.email}</p>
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
