import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Eye, FileX, Lock, Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { formatPence, parseAmountToPence, penceToInput } from '../lib/money.js';
import { formatDate, jobColor } from '../lib/jobs.js';
import { formatHours } from '../lib/time.js';
import { comparisonSentence, payslipStatus } from '../lib/payslips.js';
import { Badge, ErrorBanner, Field, JobDot } from '../components/ui.jsx';
import { PageLoader, Spinner } from '../components/Loader.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

const DATES = [
  ['payDate', 'Pay date'],
  ['periodStart', 'Period from'],
  ['periodEnd', 'Period to'],
];
const PAY = [
  ['grossPence', 'Gross pay'],
  ['taxPence', 'Tax'],
  ['niPence', 'National Insurance'],
  ['pensionPence', 'Your pension'],
  ['otherDeductionsPence', 'Other deductions'],
  ['netPence', 'Net pay'],
];
const EXTRA = [
  ['employerPensionPence', "Employer's pension"],
  ['ytdGrossPence', 'Gross pay to date'],
  ['ytdTaxPence', 'Tax to date'],
  ['ytdNiPence', 'NI to date'],
];
const MONEY = [...PAY, ...EXTRA];

// "30", "30.5", "37:30" -> minutes; "" -> null; invalid -> undefined.
function parseHoursInput(s) {
  const v = String(s ?? '').trim();
  if (v === '') return null;
  let m = v.match(/^(\d{1,3}):([0-5]\d)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = v.match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
  return m ? Math.round(Number(`${m[1]}.${m[2] ?? 0}`) * 60) : undefined;
}
const minutesToInput = (m) => (m == null ? '' : String(Math.round((m / 60) * 100) / 100));

const toForm = (p) => ({
  ...Object.fromEntries(DATES.map(([k]) => [k, p[k] ?? ''])),
  ...Object.fromEntries(MONEY.map(([k]) => [k, penceToInput(p[k])])),
  paidMinutes: minutesToInput(p.paidMinutes),
});

function fromForm(form) {
  const values = {};
  const errors = {};
  for (const [k] of DATES) values[k] = form[k] || null;
  for (const [k] of MONEY) {
    const v = parseAmountToPence(form[k]);
    if (v === undefined) errors[k] = 'Use an amount like 381.30';
    else values[k] = v;
  }
  const mins = parseHoursInput(form.paidMinutes);
  if (mins === undefined) errors.paidMinutes = 'Use hours like 30 or 37.5';
  else values.paidMinutes = mins;
  return { values, errors };
}

export default function PayslipDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, loading, setData } = useApi(`/payslips/${id}`);
  const jobs = useApi('/jobs');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading || jobs.loading) return <PageLoader label="Loading payslip…" />;
  if (error) return <ErrorBanner error={error.status === 404 ? { message: 'Payslip not found' } : error} />;
  const p = data.payslip;
  const job = jobs.data?.jobs.find((j) => j.id === p.jobId);
  const draft = p.status === 'DRAFT';
  const status = payslipStatus(p);

  async function remove() {
    setBusy(true);
    try {
      await api(`/payslips/${p.id}`, { method: 'DELETE' });
      navigate('/payslips', { replace: true });
    } catch {
      setBusy(false);
    }
  }

  async function tryAgain() {
    await api(`/payslips/${p.id}`, { method: 'DELETE' }).catch(() => {});
    navigate('/payslips/upload', { replace: true });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header className="flex items-center gap-3">
        <Link to="/payslips" aria-label="Back" className="btn-secondary p-2">
          <ArrowLeft size={18} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            {job && <JobDot color={jobColor(job)} className="size-2.5" />}
            <span className="truncate">{job?.employer ?? 'Payslip'}</span>
          </h1>
          <p className="text-sm text-slate-500">{p.payDate ? `Paid ${formatDate(p.payDate)}` : p.fileName}</p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </header>

      {draft && p.readError && (
        <div className="space-y-3 rounded-2xl bg-error-container p-5" role="alert">
          <p className="flex items-center gap-2 font-semibold text-error">
            <FileX size={18} /> We couldn't read this payslip
          </p>
          <p className="text-sm text-slate-700">{p.readError}. You can try another file, or type the figures in below.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={tryAgain}>
              Try again
            </button>
            <button type="button" className="btn-secondary" onClick={() => document.getElementById('payDate')?.focus()}>
              Enter figures by hand
            </button>
          </div>
        </div>
      )}

      {draft && !p.readError && (
        <p className="rounded-xl bg-primary-container/60 p-3 text-sm">
          Check each figure against your payslip, fix anything that's wrong, then confirm. Nothing counts until you do.
        </p>
      )}

      {p.comparison && <Comparison c={p.comparison} />}

      {draft || editing ? (
        <FiguresForm
          payslip={p}
          draft={draft}
          onSaved={(payslip) => {
            setData({ payslip });
            setEditing(false);
          }}
          onCancel={draft ? null : () => setEditing(false)}
        />
      ) : (
        <Figures p={p} onEdit={() => setEditing(true)} />
      )}

      <section className="card flex flex-wrap items-center gap-2">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-slate-500">
          <Lock size={14} className="shrink-0" /> <span className="truncate">{p.fileName}</span>
        </p>
        <a href={`/api/payslips/${p.id}/file?inline=1`} target="_blank" rel="noreferrer" className="btn-secondary px-3 py-1.5 text-xs">
          <Eye size={14} /> View
        </a>
        <a href={`/api/payslips/${p.id}/file`} download={p.fileName} className="btn-secondary px-3 py-1.5 text-xs">
          <Download size={14} /> Download
        </a>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs text-error" onClick={() => setDeleting(true)}>
          <Trash2 size={14} /> {draft ? 'Discard' : 'Delete'}
        </button>
      </section>

      <ConfirmDialog
        open={deleting}
        icon={Trash2}
        danger
        title={draft ? 'Discard this payslip?' : 'Delete this payslip?'}
        message="The file and its figures are deleted for good."
        confirmLabel={draft ? 'Discard' : 'Delete'}
        busyLabel="Deleting…"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(false)}
      />
    </div>
  );
}

function Comparison({ c }) {
  const tone = c.flagged ? 'bg-warning text-amber-800' : 'bg-success text-green-800';
  return (
    <section className={`flex gap-3 rounded-2xl p-4 text-sm ${tone}`} data-testid="shift-comparison">
      {c.flagged ? <AlertTriangle size={18} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0" />}
      <div className="space-y-1">
        <p className="font-semibold">
          {c.flagged ? 'This payslip is different from your shifts' : 'Matches your shifts'} ({formatDate(c.periodStart)} – {formatDate(c.periodEnd)})
        </p>
        <p>{comparisonSentence(c)}</p>
        {c.flagged && <p className="text-xs">Check your shifts for this period, then ask your manager about the difference.</p>}
      </div>
    </section>
  );
}

function AddsUp({ check }) {
  if (check.status === 'MISSING') return null;
  if (check.status === 'OK') {
    return (
      <p className="flex items-center gap-2 text-sm font-medium text-green-700" data-testid="adds-up">
        <CheckCircle2 size={16} /> Gross minus deductions equals net pay, to the penny.
      </p>
    );
  }
  return (
    <p className="flex items-start gap-2 rounded-xl bg-warning p-3 text-sm text-amber-800" role="alert" data-testid="adds-up">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <span>
        <strong>These figures don't add up.</strong> Gross minus deductions is {formatPence(check.differencePence + check.netPence)}, but net
        pay is {formatPence(check.netPence)} ({formatPence(Math.abs(check.differencePence))} out). A figure may have been misread: check it
        against the payslip.
      </span>
    </p>
  );
}

// Same rule as the server: gross − (tax + NI + pension + other) = net.
function liveCheck(v) {
  if (v.grossPence == null || v.netPence == null) return { status: 'MISSING' };
  const deductions = (v.taxPence ?? 0) + (v.niPence ?? 0) + (v.pensionPence ?? 0) + (v.otherDeductionsPence ?? 0);
  const differencePence = v.grossPence - deductions - v.netPence;
  return { status: differencePence === 0 ? 'OK' : 'MISMATCH', differencePence, netPence: v.netPence };
}

function Figures({ p, onEdit }) {
  const row = (label, value) => (
    <div key={label} className="flex justify-between gap-4 px-4 py-2.5 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-semibold tabular-nums">{value}</dd>
    </div>
  );
  return (
    <section className="card space-y-3 p-0 pb-3">
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="font-semibold">Figures</h2>
        <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={onEdit}>
          <Pencil size={14} /> Edit
        </button>
      </div>
      <dl className="divide-y divide-outline">
        {row('Pay period', p.periodStart ? `${formatDate(p.periodStart)} – ${formatDate(p.periodEnd)}` : '—')}
        {row('Hours paid', p.paidMinutes == null ? '—' : formatHours(p.paidMinutes))}
        {MONEY.map(([k, label]) => row(label, formatPence(p[k])))}
      </dl>
      <div className="px-4">
        <AddsUp check={{ ...p.check, netPence: p.netPence }} />
      </div>
    </section>
  );
}

function FiguresForm({ payslip, draft, onSaved, onCancel }) {
  const [form, setForm] = useState(() => toForm(payslip));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const first = useRef(null);
  const quotes = payslip.quotes ?? {};
  const { values } = fromForm(form);
  const check = liveCheck(values);

  useEffect(() => setForm(toForm(payslip)), [payslip]);

  async function save(confirm) {
    const { values: v, errors: errs } = fromForm(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(confirm ? 'confirm' : 'save');
    setError(null);
    try {
      let res = await api(`/payslips/${payslip.id}`, { method: 'PATCH', body: v });
      if (confirm) res = await api(`/payslips/${payslip.id}/confirm`, { method: 'POST' });
      onSaved(res.payslip);
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  const input = (k, label, props = {}) => (
    <Field key={k} label={label} htmlFor={k} error={errors[k]} hint={quotes[k] ? `On payslip: “${quotes[k]}”` : undefined}>
      <input
        id={k}
        className="input tabular-nums"
        value={form[k]}
        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
        aria-invalid={!!errors[k]}
        {...props}
      />
    </Field>
  );

  return (
    <form
      className="card space-y-5"
      noValidate
      aria-label="Payslip figures"
      onSubmit={(e) => {
        e.preventDefault();
        save(draft);
      }}
    >
      <ErrorBanner error={error && !error.details?.length ? error : error?.details?.length ? { message: error.message } : null} />
      <div className="grid gap-3 sm:grid-cols-3">
        {DATES.map(([k, label]) => input(k, label, { type: 'date', ref: k === 'payDate' ? first : undefined }))}
      </div>
      {input('paidMinutes', 'Hours paid', { inputMode: 'decimal', placeholder: '30.5' })}
      <div className="grid gap-3 sm:grid-cols-2">{PAY.map(([k, label]) => input(k, `${label} (£)`, { inputMode: 'decimal', placeholder: '0.00' }))}</div>
      <AddsUp check={check} />
      <details className="rounded-xl border border-outline p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Employer pension and year-to-date figures</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{EXTRA.map(([k, label]) => input(k, `${label} (£)`, { inputMode: 'decimal', placeholder: '0.00' }))}</div>
      </details>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={!!busy}>
            Cancel
          </button>
        )}
        {draft && (
          <button type="button" className="btn-secondary" onClick={() => save(false)} disabled={!!busy}>
            {busy === 'save' ? <Spinner /> : null} Save for later
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={!!busy}>
          {busy && busy !== 'save' ? <Spinner /> : null} {draft ? 'Confirm figures' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
