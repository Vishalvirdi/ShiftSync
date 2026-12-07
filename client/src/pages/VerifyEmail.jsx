import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { MailCheck } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { api, ApiError } from '../lib/api.js';
import { Field } from '../components/ui.jsx';
import AuthLayout from './AuthLayout.jsx';
import { PageLoader, Spinner } from '../components/Loader.jsx';

// After sign-up: type in the 6-digit code we emailed. Until then the rest of the app is locked.
export default function VerifyEmail() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(state?.emailSent === false ? "We couldn't send the email. Tap “Send a new code” to try again." : null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  // Seconds until "Send a new code" works again: the server knows when the last code went out.
  const [wait, setWait] = useState(user?.resendInSecs ?? 0);
  useEffect(() => {
    if (user?.resendInSecs) setWait(user.resendInSecs);
  }, [user?.resendInSecs]);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  if (user === undefined) return <PageLoader fullScreen label="Opening ShiftSync…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.emailVerified) return <Navigate to="/jobs" replace />;

  async function verify(value = code) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api('/auth/verify-email', { method: 'POST', body: { code: value } });
      await refresh();
      navigate('/jobs', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.fieldErrors.code || err.message : 'Something went wrong');
      setBusy(false);
    }
  }

  async function resend() {
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      await api('/auth/resend-code', { method: 'POST' });
      setNotice('New code sent. Codes from before it no longer work.');
      setCode('');
      setWait(60);
    } catch (err) {
      const retry = err instanceof ApiError ? Number(err.fieldErrors.retryAfterSecs) : 0;
      if (retry) setWait(retry);
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setSending(false);
    }
  }

  function onChange(e) {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6) verify(digits); // pasted or typed the whole code
  }

  return (
    <AuthLayout title="Check your email" subtitle={`We sent a 6-digit code to ${user.email}. It works for 10 minutes.`}>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          verify();
        }}
      >
        <div className="flex items-center gap-3 rounded-lg bg-primary-container p-3 text-sm text-primary">
          <MailCheck size={18} className="shrink-0" />
          <span>Can't see it? Check spam or junk.</span>
        </div>
        {notice && (
          <p role="status" className="rounded-lg bg-success px-3 py-2 text-sm font-medium text-green-700">
            {notice}
          </p>
        )}
        <Field label="Code" htmlFor="code" error={error}>
          <input
            id="code"
            className="input text-center font-mono text-2xl tracking-[0.5em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={onChange}
            aria-invalid={!!error}
          />
        </Field>
        <button type="submit" className="btn-primary w-full" disabled={busy || code.length !== 6}>
          {busy ? (
            <>
              <Spinner /> Checking…
            </>
          ) : (
            'Confirm email'
          )}
        </button>
      </form>
      <div className="flex items-center justify-between gap-3 text-sm">
        <button type="button" className="font-semibold text-primary disabled:text-slate-400" onClick={resend} disabled={sending || wait > 0}>
          {sending ? 'Sending…' : wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
        </button>
        <button type="button" className="text-slate-500 underline-offset-2 hover:underline" onClick={logout}>
          Wrong email? Log out
        </button>
      </div>
    </AuthLayout>
  );
}
