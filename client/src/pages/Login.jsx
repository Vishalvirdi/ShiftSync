import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthContext.jsx';
import { Field, ErrorBanner } from '../components/ui.jsx';
import AuthLayout from './AuthLayout.jsx';
import { Spinner } from '../components/Loader.jsx';

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from || '/';
  const [params] = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={from} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(form.email, form.password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <AuthLayout title="Log in" subtitle="Your shifts, pay and payslips in one place.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {params.get('deleted') === '1' && (
          <p role="status" className="rounded-lg bg-success px-3 py-2 text-sm font-medium text-green-700">
            Your account and everything in it have been deleted.
          </p>
        )}
        <ErrorBanner error={error} />
        <Field label="Email" htmlFor="email">
          <input id="email" type="email" autoComplete="email" className="input" value={form.email} onChange={set('email')} required />
        </Field>
        <Field label="Password" htmlFor="password">
          <input id="password" type="password" autoComplete="current-password" className="input" value={form.password} onChange={set('password')} required />
        </Field>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Logging in…
            </>
          ) : (
            'Log in'
          )}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        New here?{' '}
        <Link to="/register" className="font-semibold text-primary">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
