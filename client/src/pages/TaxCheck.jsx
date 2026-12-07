import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { CheckCircle2, Download, Landmark, TriangleAlert, Unplug } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { formatPence } from '../lib/money.js';
import { formatDate, jobColor, todayISO } from '../lib/jobs.js';
import { taxYearLabel, taxYearStartOf } from '../lib/payslips.js';
import { Badge, ErrorBanner, Field, JobDot } from '../components/ui.jsx';
import { PageLoader, Spinner } from '../components/Loader.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

const OUTCOMES = {
  connected: ['success', 'Connected to HMRC. Now import a tax year.'],
  bad_state: ['error', "That sign-in didn't start here or took too long, so it was rejected. Try connecting again."],
  denied: ['error', 'You chose not to give ShiftSync access at HMRC.'],
  failed: ['error', "HMRC didn't accept the sign-in. Try connecting again."],
};

export default function TaxCheck() {
  const [params, setParams] = useSearchParams();
  const status = useApi('/hmrc');
  const jobs = useApi('/jobs');
  const lastYear = taxYearStartOf(todayISO()) - 1;
  const [year, setYear] = useState(lastYear);
  const cmp = useApi(`/hmrc/tax-year?year=${year}`);
  const outcome = OUTCOMES[params.get('hmrc')];

  if (status.loading || jobs.loading) return <PageLoader label="Loading…" />;
  if (status.error) return <ErrorBanner error={status.error} />;
  const s = status.data;

  return (
    <div className="max-w-4xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Tax year check</h1>
        <p className="mt-1 text-sm text-slate-500">
          HMRC's pay figures for each employer against the total on your payslips. Uses HMRC's test (sandbox) service: sign in with an HMRC test user.
        </p>
      </header>

      {outcome && (
        <div
          role={outcome[0] === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl p-3 text-sm ${outcome[0] === 'error' ? 'bg-error-container text-error' : 'bg-success text-green-800'}`}
        >
          {outcome[0] === 'error' ? <TriangleAlert size={16} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" />}
          <span className="flex-1">{outcome[1]}</span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => setParams({})}>
            OK
          </button>
        </div>
      )}

      <Connection s={s} onChange={() => { status.reload(); cmp.reload(); }} />

      {s.connected && (
        <ImportForm
          s={s}
          year={year}
          setYear={setYear}
          lastYear={lastYear}
          onImported={(data) => {
            cmp.setData(data);
            status.reload();
          }}
        />
      )}

      {cmp.loading ? (
        <PageLoader label="Comparing…" />
      ) : cmp.error ? (
        <ErrorBanner error={cmp.error} />
      ) : (
        <Comparison c={cmp.data} jobs={jobs.data.jobs} onChange={cmp.setData} />
      )}
    </div>
  );
}

function Connection({ s, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(false);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api('/hmrc/connect', { method: 'POST' });
      window.location.assign(url); // off to HMRC's sign-in page
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api('/hmrc', { method: 'DELETE' });
      setConfirming(false);
      onChange();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-wrap items-center gap-4" aria-label="HMRC connection">
      <span className="grid size-11 place-items-center rounded-full bg-primary-container text-primary">
        <Landmark size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">HMRC</p>
        <p className="text-sm text-slate-500" data-testid="hmrc-status">
          {s.mode === 'off'
            ? "Not set up on this server (needs an HMRC Developer Hub sandbox app)."
            : s.connected
              ? `Connected on ${formatDate(new Date(s.connectedAt).toISOString().slice(0, 10))}`
              : 'Not connected'}
        </p>
        <ErrorBanner error={error} />
      </div>
      {s.mode !== 'off' &&
        (s.connected ? (
          <button type="button" className="btn-secondary text-error" onClick={() => setConfirming(true)}>
            <Unplug size={16} /> Disconnect HMRC
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={connect} disabled={busy}>
            {busy ? <Spinner /> : <Landmark size={16} />} Connect HMRC
          </button>
        ))}
      <ConfirmDialog
        open={confirming}
        icon={Unplug}
        danger
        title="Disconnect HMRC?"
        message="ShiftSync deletes its HMRC sign-in, your saved UTR and the figures it imported. Your payslips stay."
        confirmLabel="Disconnect"
        busyLabel="Disconnecting…"
        busy={busy}
        onConfirm={disconnect}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}

function ImportForm({ s, year, setYear, lastYear, onImported }) {
  const [utr, setUtr] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const years = Array.from({ length: 6 }, (_, i) => lastYear + 1 - i);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      onImported(await api('/hmrc/import', { method: 'POST', body: { taxYear: year, ...(utr.trim() && { utr: utr.trim() }) } }));
      setUtr('');
    } catch (err) {
      setErrors(err.fieldErrors || {});
      if (!err.details?.length) setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4" noValidate aria-label="Import from HMRC">
      <ErrorBanner error={error} />
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Tax year" htmlFor="hmrcYear">
          <select id="hmrcYear" className="input" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {taxYearLabel(y)}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Self Assessment UTR"
          htmlFor="hmrcUtr"
          error={errors.utr}
          hint={s.utrEnding ? `Saved (ends ${s.utrEnding}). Leave empty to use it.` : '10 digits, from your test user'}
        >
          <input id="hmrcUtr" inputMode="numeric" autoComplete="off" className="input" value={utr} onChange={(e) => setUtr(e.target.value)} aria-invalid={!!errors.utr} />
        </Field>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? <Spinner /> : <Download size={16} />} Import from HMRC
        </button>
      </div>
    </form>
  );
}

function DifferenceBadge({ r }) {
  if (r.differencePence == null) return <Badge tone="neutral">{r.jobId ? 'No HMRC figure' : 'Pick a job'}</Badge>;
  if (!r.flagged) return <Badge tone="success">Matches</Badge>;
  return <Badge tone="warning">{`${formatPence(Math.abs(r.differencePence))} ${r.differencePence > 0 ? 'more on HMRC' : 'less on HMRC'}`}</Badge>;
}

function Comparison({ c, jobs, onChange }) {
  const [error, setError] = useState(null);
  async function link(id, jobId) {
    setError(null);
    try {
      onChange(await api(`/hmrc/employments/${id}`, { method: 'PATCH', body: { jobId: jobId || null } }));
    } catch (err) {
      setError(err);
    }
  }

  if (!c.imported) {
    return (
      <section className="card text-sm text-slate-500" aria-label={`Tax year ${c.label}`}>
        Nothing imported from HMRC for {c.label} yet. Connect HMRC, then import the tax year.
      </section>
    );
  }

  return (
    <section className="space-y-3" aria-label={`Tax year ${c.label}`}>
      <ErrorBanner error={error} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="px-4 pt-4 text-left font-semibold">
            Tax year {c.label} <span className="font-normal text-slate-500">· imported {formatDate(new Date(c.importedAt).toISOString().slice(0, 10))}</span>
          </caption>
          <thead className="text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Employer (HMRC)</th>
              <th className="px-4 py-3 text-right font-medium">HMRC pay</th>
              <th className="px-4 py-3 font-medium">Your job</th>
              <th className="px-4 py-3 text-right font-medium">Your payslips</th>
              <th className="px-4 py-3 font-medium">Difference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline">
            {c.employments.map((r) => {
              const job = jobs.find((j) => j.id === r.jobId);
              return (
                <tr key={r.id} className={r.flagged ? 'bg-warning/40' : ''} data-testid="hmrc-row">
                  <td className="px-4 py-3">
                    <p className="font-medium">{r.employerName ?? 'Employer'}</p>
                    <p className="text-xs text-slate-500">{r.employerPayeReference}</p>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatPence(r.hmrcPayPence)}</td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2">
                      {job && <JobDot color={jobColor(job)} />}
                      <select
                        aria-label={`Job for ${r.employerName ?? r.employerPayeReference}`}
                        className="input py-1.5"
                        value={r.jobId ?? ''}
                        onChange={(e) => link(r.id, e.target.value)}
                      >
                        <option value="">Not one of my jobs</option>
                        {jobs.map((j) => (
                          <option key={j.id} value={j.id}>
                            {j.employer}
                          </option>
                        ))}
                      </select>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.payslipGrossPence == null ? '—' : formatPence(r.payslipGrossPence)}
                    {r.jobId && <span className="block text-xs text-slate-500">{r.payslipCount} payslips</span>}
                  </td>
                  <td className="px-4 py-3">
                    <DifferenceBadge r={r} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-outline font-semibold">
            <tr>
              <td className="px-4 py-3">Total</td>
              <td className="px-4 py-3 text-right tabular-nums" data-testid="hmrc-total">{formatPence(c.totals.hmrcPayPence)}</td>
              <td />
              <td className="px-4 py-3 text-right tabular-nums">{formatPence(c.totals.payslipGrossPence)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {c.employments.some((r) => r.flagged) && (
        <p className="text-xs text-slate-500">
          More on HMRC often means payslips you haven't uploaded yet. Less on HMRC can mean pay your employer hasn't reported: check your P60.
        </p>
      )}
      {c.unmatchedJobs.length > 0 && (
        <p className="text-sm text-slate-600">
          HMRC has no employment matched to:{' '}
          {c.unmatchedJobs.map((j) => `${j.employer} (${formatPence(j.payslipGrossPence)} on payslips)`).join(', ')}. Pick its job above if it's there under another name.
        </p>
      )}
    </section>
  );
}
