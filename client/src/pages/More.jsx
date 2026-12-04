import { LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';

export default function More() {
  const { user, logout } = useAuth();

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-semibold">More</h1>
      <section className="card space-y-1">
        <p className="text-xs text-slate-500">Logged in as</p>
        <p className="font-semibold">{user.email}</p>
      </section>
      <button
        type="button"
        className="btn-secondary w-full"
        onClick={logout}
      >
        <LogOut size={16} /> Log out
      </button>
    </div>
  );
}
