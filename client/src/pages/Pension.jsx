import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router';
import { BellRing, ExternalLink, PiggyBank, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { formatBp, formatPence, parseAmountToPence, parsePercentToBp } from '../lib/money.js';
import { formatDate, jobColor, pensionLabel, todayISO } from '../lib/jobs.js';
import { ErrorBanner, Field, JobDot } from '../components/ui.jsx';
import { PageLoader, Spinner } from '../components/Loader.jsx';

// Recharts loads only when there's a chart to show.
const PensionChart = lazy(() => import('../components/charts.jsx').then((m) => ({ default: m.PensionChart })));
const COLORS = { employee: '#4338CA', employer: '#0D9488', relief: '#D97706', pot: '#0F172A' };

export default function Pension() {
  const { data, error, loading, setData } = useApi('/pension');
  if (loading) return <PageLoader label="Adding up your pension…" />;
  if (error) return <ErrorBanner error={error} />;
  const update = (pensions) => setData({ pensions });

  return (
    <div className="max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Pension</h1>
        <p className="mt-1 text-sm text-slate-500">Paid in from your confirmed payslips, against the pot value you copy from your provider's app.</p>
      </header>

      {data.pensions.length === 0 ? (
        <section className="card flex flex-col items-center px-6 py-10 text-center">
          <span className="mb-4 grid size-12 place-items-center rounded-full bg-primary-container text-primary">
            <PiggyBank size={22} />
          </span>
          <h2 className="text-lg font-semibold">No workplace pension yet</h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500">
            Set the pension method on a job (copy it from your payslip), then confirm payslips: each one adds what you and your employer paid in.
          </p>
          <Link to="/jobs" className="btn-primary mt-5">
            Go to Jobs
          </Link>
        </section>
      ) : (
        data.pensions.map((p) => <JobPension key={p.jobId} p={p} onChange={update} />)
      )}
    </div>
  );
}

function JobPension({ p, onChange }) {
  const s = p.scheme;
  return (
    <section className="space-y-4" aria-labelledby={`pension-${p.jobId}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id={`pension-${p.jobId}`} className="flex items-center gap-2 text-lg font-semibold">
            <JobDot color={jobColor(p)} className="size-2.5" /> {p.employer}
          </h2>
          <p className="text-sm text-slate-500">
            {s ? `${s.provider} · ` : ''}
            {p.method === 'NONE' ? 'No pension method set' : `${pensionLabel(p.method)} · you ${formatBp(p.percentBp)}`}
            {s ? ` · employer ${formatBp(s.employerPercentBp)}` : ''}
          </p>
        </div>
        {s?.link && (
          <a href={s.link} target="_blank" rel="noreferrer" className="btn-secondary px-3 py-1.5 text-xs">
            <ExternalLink size={14} /> Open {s.provider}
          </a>
        )}
      </div>

      {!s ? (
        <SchemeForm jobId={p.jobId} onChange={onChange} />
      ) : (
        <>
          {p.reminderDue && (
            <div role="note" aria-label="Pot value reminder" className="flex gap-3 rounded-2xl border border-amber-200 bg-warning p-4 text-sm text-amber-800">
              <BellRing size={18} className="mt-0.5 shrink-0" />
              <p>
                {p.latestPot
                  ? `Your last ${s.provider} pot value is from ${formatDate(p.latestPot.date)}. `
                  : `Add your ${s.provider} pot value to see how it grows. `}
                Open the {s.provider} app, copy today's pot value, and add it below.
              </p>
            </div>
          )}

          <Totals p={p} />

          {p.series.length > 0 && (
            <div className="card space-y-3">
              <h3 className="font-semibold">Paid in and pot value</h3>
              <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600" aria-label="Legend">
                {[
                  ['You', COLORS.employee],
                  ['Employer', COLORS.employer],
                  ['Tax relief', COLORS.relief],
                ].map(([label, color]) => (
                  <li key={label} className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: color }} /> {label}
                  </li>
                ))}
                <li className="flex items-center gap-1.5">
                  <span className="h-0.5 w-3 rounded" style={{ background: COLORS.pot }} /> Pot value
                </li>
              </ul>
              <Suspense fallback={<div className="h-56 animate-pulse rounded-xl bg-slate-100" aria-hidden="true" />}>
                <PensionChart series={p.series} />
              </Suspense>
            </div>
          )}

          <PotForm p={p} onChange={onChange} />
          <History p={p} onChange={onChange} />
          <SchemeSettings p={p} onChange={onChange} />
        </>
      )}
    </section>
  );
}

function Totals({ p }) {
  const t = p.totals;
  const tiles = [
    ['You paid in', formatPence(t.employeePence)],
    ['Employer', formatPence(t.employerPence)],
    ['Tax relief', formatPence(t.reliefPence)],
    ['Total paid in', formatPence(t.totalPence)],
    ['Pot value', p.latestPot ? formatPence(p.latestPot.valuePence) : '—', p.latestPot ? `on ${formatDate(p.latestPot.date)}` : 'not added yet'],
    [
      'Growth',
      p.growthPence == null ? '—' : `${p.growthPence < 0 ? '−' : '+'}${formatPence(Math.abs(p.growthPence))}`,
      'pot value minus paid in',
    ],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="pension-totals">
      {tiles.map(([label, value, note]) => (
        <div key={label} className="card space-y-0.5 p-3">
          <dt className="text-xs text-slate-500">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          {note && <dd className="text-xs text-slate-500">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function SchemeForm({ jobId, onChange, scheme, onDone }) {
  const [form, setForm] = useState({
    provider: scheme?.provider ?? 'Nest',
    employerPercent: scheme ? String(scheme.employerPercentBp / 100) : '3',
    websiteUrl: scheme?.websiteUrl ?? '',
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const employerPercentBp = parsePercentToBp(form.employerPercent);
    if (employerPercentBp == null) return setErrors({ employerPercentBp: 'Use a percentage like 3' });
    setBusy(true);
    setErrors({});
    try {
      const res = await api(`/pension/${jobId}/scheme`, {
        method: 'PUT',
        body: { provider: form.provider, employerPercentBp, websiteUrl: form.websiteUrl.trim() || null },
      });
      onChange(res.pensions);
      onDone?.();
    } catch (err) {
      setErrors(err.fieldErrors?.provider || err.fieldErrors?.websiteUrl ? err.fieldErrors : { form: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4" noValidate aria-label={scheme ? 'Pension settings' : 'Track this pension'}>
      {!scheme && <p className="text-sm text-slate-600">Track this pension: add the provider and what your employer pays in.</p>}
      {errors.form && <ErrorBanner error={{ message: errors.form }} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Provider" htmlFor={`provider-${jobId}`} error={errors.provider}>
          <input id={`provider-${jobId}`} className="input" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} />
        </Field>
        <Field label="Employer pays (%)" htmlFor={`employer-${jobId}`} error={errors.employerPercentBp}>
          <input id={`employer-${jobId}`} inputMode="decimal" className="input" value={form.employerPercent} onChange={(e) => setForm({ ...form, employerPercent: e.target.value })} />
        </Field>
        <Field label="Website (optional)" htmlFor={`url-${jobId}`} error={errors.websiteUrl} hint="Nest links itself">
          <input id={`url-${jobId}`} type="url" placeholder="https://" className="input" value={form.websiteUrl} onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        {onDone && (
          <button type="button" className="btn-secondary" onClick={onDone}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy && <Spinner />} {scheme ? 'Save' : 'Start tracking'}
        </button>
      </div>
    </form>
  );
}

function PotForm({ p, onChange }) {
  const [form, setForm] = useState({ date: todayISO(), value: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const valuePence = parseAmountToPence(form.value);
    if (valuePence == null || valuePence === undefined) return setErrors({ valuePence: 'Enter the pot value, like 1,234.56' });
    setBusy(true);
    setErrors({});
    try {
      const res = await api(`/pension/${p.jobId}/pots`, { method: 'POST', body: { date: form.date, valuePence } });
      onChange(res.pensions);
      setForm({ date: todayISO(), value: '' });
    } catch (err) {
      setErrors(err.details?.length ? err.fieldErrors : { valuePence: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-3" noValidate aria-label="Add pot value">
      <h3 className="font-semibold">Add pot value</h3>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" htmlFor={`potDate-${p.jobId}`} error={errors.date}>
          <input id={`potDate-${p.jobId}`} type="date" max={todayISO()} className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <Field label="Pot value (£)" htmlFor={`potValue-${p.jobId}`} error={errors.valuePence}>
          <input
            id={`potValue-${p.jobId}`}
            inputMode="decimal"
            placeholder="1,234.56"
            className="input tabular-nums"
            value={form.value}
            onChange={(e) => setForm({ ...form, value: e.target.value })}
            aria-invalid={!!errors.valuePence}
          />
        </Field>
      </div>
      <button type="submit" className="btn-primary w-full sm:w-auto" disabled={busy}>
        {busy && <Spinner />} Add pot value
      </button>
    </form>
  );
}

function History({ p, onChange }) {
  async function removePot(id) {
    await api(`/pension/pots/${id}`, { method: 'DELETE' });
    onChange((await api('/pension')).pensions);
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card space-y-2" aria-label="Pot values">
        <h3 className="font-semibold">Pot values</h3>
        {p.potValues.length === 0 ? (
          <p className="text-sm text-slate-500">None yet.</p>
        ) : (
          <ul className="divide-y divide-outline text-sm">
            {p.potValues.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2">
                <span>{formatDate(v.date)}</span>
                <span className="flex items-center gap-2 font-semibold tabular-nums">
                  {formatPence(v.valuePence)}
                  <button type="button" aria-label={`Delete pot value from ${formatDate(v.date)}`} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-error" onClick={() => removePot(v.id)}>
                    <Trash2 size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card space-y-2" aria-label="Contributions">
        <h3 className="font-semibold">From payslips</h3>
        {p.contributions.length === 0 ? (
          <p className="text-sm text-slate-500">
            Nothing yet. Confirm a payslip that shows a pension deduction.{' '}
            <Link to="/payslips" className="font-medium text-primary">
              Payslips
            </Link>
          </p>
        ) : (
          <ul className="divide-y divide-outline text-sm">
            {p.contributions.map((c) => (
              <li key={c.payslipId} className="py-2">
                <Link to={`/payslips/${c.payslipId}`} className="flex justify-between gap-3 hover:text-primary">
                  <span>{formatDate(c.date)}</span>
                  <span className="text-right tabular-nums">
                    <span className="font-semibold">{formatPence(c.employeePence + c.employerPence + c.reliefPence)}</span>
                    <span className="block text-xs text-slate-500">
                      you {formatPence(c.employeePence)} · employer {formatPence(c.employerPence)}
                      {c.reliefPence ? ` · relief ${formatPence(c.reliefPence)}` : ''}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SchemeSettings({ p, onChange }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <SchemeForm jobId={p.jobId} scheme={p.scheme} onChange={onChange} onDone={() => setEditing(false)} />;
  return (
    <button type="button" className="text-sm font-medium text-primary" onClick={() => setEditing(true)}>
      Change pension settings
    </button>
  );
}
