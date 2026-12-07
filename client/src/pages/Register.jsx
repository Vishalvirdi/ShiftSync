import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext.jsx';
import { Field, ErrorBanner } from '../components/ui.jsx';
import AuthLayout from './AuthLayout.jsx';
import { Spinner } from '../components/Loader.jsx';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function Register() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '', birthMonth: '', birthYear: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Already logged in: home (or the email check, if it isn't done yet).
  if (user && !busy) return <Navigate to={user.emailVerified ? '/jobs' : '/verify-email'} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { emailSent } = await register({
        email: form.email,
        password: form.password,
        birthMonth: Number(form.birthMonth),
        birthYear: Number(form.birthYear),
      });
      // Next: type in the code we emailed. Stay "busy" so the logged-in redirect above
      // doesn't fire a second navigation (without this state) before this one lands.
      navigate('/verify-email', { replace: true, state: { emailSent } });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const fe = error?.fieldErrors || {};

  return (
    <AuthLayout title="Create your account" subtitle="Free, private, and only for you.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && !error.details?.length && <ErrorBanner error={error} />}
        <Field label="Email" htmlFor="email" error={fe.email}>
          <input id="email" type="email" autoComplete="email" className="input" value={form.email} onChange={set('email')} aria-invalid={!!fe.email} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 10 characters." error={fe.password}>
          <input id="password" type="password" autoComplete="new-password" className="input" value={form.password} onChange={set('password')} aria-invalid={!!fe.password} />
        </Field>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium text-slate-700">Birth month and year</legend>
          <div className="grid grid-cols-2 gap-3">
            <select aria-label="Birth month" className="input" value={form.birthMonth} onChange={set('birthMonth')} aria-invalid={!!fe.birthMonth}>
              <option value="">Month</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <input aria-label="Birth year" inputMode="numeric" placeholder="Year" className="input" value={form.birthYear} onChange={set('birthYear')} aria-invalid={!!fe.birthYear} />
          </div>
          <p className="text-xs text-slate-500">Only used to check your pay against the minimum wage for your age.</p>
          {(fe.birthMonth || fe.birthYear) && (
            <p className="text-xs font-medium text-error">Enter a valid month and year.</p>
          )}
        </fieldset>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? (
            <>
              <Spinner /> Creating…
            </>
          ) : (
            'Create account'
          )}
        </button>
      </form>
      <p className="text-center text-sm text-slate-500">
        Have an account?{' '}
        <Link to="/login" className="font-semibold text-primary">
          Log in
        </Link>
      </p>
    </AuthLayout>
  );
}
