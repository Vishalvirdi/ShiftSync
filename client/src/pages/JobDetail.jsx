import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, CalendarClock, CalendarX, Pencil, RotateCcw } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { formatPence, formatPenceWhole, parsePoundsToPence, formatBp, formatMultiplier } from '../lib/money.js';
import { formatHours } from '../lib/time.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import TaskList from '../components/TaskList.jsx';
import {
  jobColor, frequencyLabel, arrearsLabel, paydayLabel, pensionLabel, formatMonthYear, formatDate, todayISO,
} from '../lib/jobs.js';
import { JobDot, Badge, Field, ErrorBanner } from '../components/ui.jsx';
import { PageLoader, Spinner } from '../components/Loader.jsx';

const TABS = ['Details', 'Pay rates', 'Tasks'];

export default function JobDetail() {
  const { id } = useParams();
  const { data, error, loading, setData } = useApi(`/jobs/${id}`);
  const [params] = useSearchParams();
  const [tab, setTab] = useState(TABS.includes(params.get('tab')) ? params.get('tab') : 'Pay rates');

  if (loading) return <PageLoader label="Loading job…" />;
  if (error) return <ErrorBanner error={error.status === 404 ? { message: 'Job not found' } : error} />;
  const { job } = data;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header className="flex items-center gap-3">
        <Link to="/jobs" aria-label="Back" className="btn-secondary p-2">
          <ArrowLeft size={18} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <JobDot color={jobColor(job)} className="size-2.5" /> <span className="truncate">{job.employer}</span>
          </h1>
          <p className="text-sm text-slate-500">
            {job.title} · {formatPence(job.currentRatePence)}/h
          </p>
        </div>
        <Link to={`/jobs/${id}/edit`} className="btn-secondary px-3 py-1.5 text-xs">
          <Pencil size={14} /> Edit
        </Link>
      </header>

      <div role="tablist" className="grid grid-cols-3 border-b border-outline">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 py-2.5 text-sm font-medium ${
              tab === t ? 'border-primary text-primary' : 'border-transparent text-slate-500'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'Details' && <Details job={job} onChange={(j) => setData({ job: { ...j, stats: job.stats } })} />}
      {tab === 'Pay rates' && <PayRates job={job} onChange={(job) => setData({ job })} />}
      {tab === 'Tasks' && (
        <TaskList jobId={job.id} />
      )}
    </div>
  );
}

function Rows({ rows }) {
  return (
    <dl className="card divide-y divide-outline p-0">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4 px-4 py-3 text-sm">
          <dt className="text-slate-500">{label}</dt>
          <dd className="text-right font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Details({ job, onChange }) {
  const s = job.stats;
  return (
    <div className="space-y-4">
      <section className="card grid grid-cols-3 gap-2 text-center" aria-label="Totals so far" data-testid="job-detail-totals">
        <div>
          <p className="text-xs text-slate-500">Hours</p>
          <p className="font-semibold">{formatHours(s.minutes)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Earned</p>
          <p className="font-semibold">{formatPenceWhole(s.grossPence)}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Avg rate</p>
          <p className="font-semibold">{s.avgRatePence ? `${formatPence(s.avgRatePence)}/h` : '—'}</p>
        </div>
      </section>
    <Rows
      rows={[
        ['Employer', job.employer],
        ['Role', job.title],
        ['Started', formatDate(job.startDate)],
        ['Ended', job.endDate ? formatDate(job.endDate) : 'Still working here'],
        ['Payday', paydayLabel(job)],
        ['Tax code', job.taxCode],
        ['Pension', job.pensionMethod === 'NONE' ? pensionLabel('NONE') : `${pensionLabel(job.pensionMethod)} · ${formatBp(job.pensionPercentBp)}`],
        ['Extra pay', extrasSummary(job)],
      ]}
    />
      <EndJob job={job} onChange={onChange} />
    </div>
  );
}

// End a job (it moves to Past jobs, its shifts and totals stay) or reopen a past one.
function EndJob({ job, onChange }) {
  const [open, setOpen] = useState(false);
  const [endDate, setEndDate] = useState(todayISO());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save(value) {
    setBusy(true);
    setError(null);
    try {
      const res = await api(`/jobs/${job.id}`, { method: 'PATCH', body: { endDate: value } });
      onChange(res.job);
      setOpen(false);
    } catch (err) {
      setError(err.fieldErrors?.endDate ? { message: err.fieldErrors.endDate } : err);
    } finally {
      setBusy(false);
    }
  }

  if (job.status === 'PAST') {
    return (
      <div className="space-y-2">
        <ErrorBanner error={error} />
        <button type="button" className="btn-secondary w-full" onClick={() => save(null)} disabled={busy}>
          {busy ? <Spinner /> : <RotateCcw size={16} />} Reopen job
        </button>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className="btn-secondary w-full text-error"
        onClick={() => {
          setEndDate(job.endDate ?? todayISO());
          setError(null);
          setOpen(true);
        }}
      >
        <CalendarX size={16} /> End job
      </button>
      <ConfirmDialog
        open={open}
        icon={CalendarX}
        danger
        title={`End your job at ${job.employer}?`}
        message="It moves to Past jobs. Its shifts, pay history and totals are kept."
        confirmLabel="End job"
        busyLabel="Saving…"
        busy={busy}
        onConfirm={() => save(endDate)}
        onCancel={() => setOpen(false)}
      >
        <div className="space-y-2">
          <ErrorBanner error={error} />
          <Field label="Last day" htmlFor="jobEndDate">
            <input id="jobEndDate" type="date" className="input" min={job.startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
        </div>
      </ConfirmDialog>
    </>
  );
}

function PayRates({ job, onChange }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ rate: '', effectiveFrom: todayISO() });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const today = todayISO();

  async function submit(e) {
    e.preventDefault();
    const ratePence = parsePoundsToPence(form.rate);
    if (ratePence == null) return setErrors({ ratePence: 'Enter a rate like 12.71' });
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      const res = await api(`/jobs/${job.id}/rates`, { method: 'POST', body: { ratePence, effectiveFrom: form.effectiveFrom } });
      onChange(res.job);
      setOpen(false);
      setForm({ rate: '', effectiveFrom: todayISO() });
    } catch (err) {
      setErrors(err.fieldErrors || {});
      if (!err.details?.length) setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Rows
        rows={[
          ['Role', job.title],
          ['Pay frequency', `${frequencyLabel(job.payFrequency)} (${arrearsLabel(job)})`],
          ['Started', formatMonthYear(job.startDate)],
          ['Tax code', job.taxCode],
        ]}
      />

      <ul className="card divide-y divide-outline p-0" aria-label="Rate history">
        {job.rates.map((r, i) => {
          const active = r.id === job.currentRateId;
          const future = r.effectiveFrom > today;
          const first = i === job.rates.length - 1;
          return (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className={`font-semibold ${active ? '' : 'text-slate-500'}`}>
                  {formatPence(r.ratePence)} from {formatDate(r.effectiveFrom)}
                </p>
                <p className="text-xs text-slate-500">
                  {active ? 'Current hourly rate' : future ? 'Upcoming rate' : first ? 'Starting rate' : 'Earlier rate'}
                </p>
              </div>
              {active && <Badge>Active</Badge>}
              {future && <Badge tone="neutral">Upcoming</Badge>}
            </li>
          );
        })}
      </ul>

      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="btn-secondary w-full text-primary">
          <CalendarClock size={16} /> Change rate from date…
        </button>
      ) : (
        <form onSubmit={submit} className="card space-y-4" noValidate aria-label="Change rate">
          <p className="text-sm text-slate-500">
            Adds a new rate from this date. Earlier shifts keep their old rate.
          </p>
          <ErrorBanner error={error} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="New rate (£/h)" htmlFor="newRate" error={errors.ratePence}>
              <input id="newRate" inputMode="decimal" placeholder="12.71" className="input" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} aria-invalid={!!errors.ratePence} />
            </Field>
            <Field label="From" htmlFor="effectiveFrom" error={errors.effectiveFrom}>
              <input id="effectiveFrom" type="date" className="input" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} aria-invalid={!!errors.effectiveFrom} />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? (
                <>
                  <Spinner /> Saving…
                </>
              ) : (
                'Save rate'
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function extrasSummary(job) {
  const parts = [];
  if (job.sundayMultiplierBp) parts.push(`Sundays ${formatMultiplier(job.sundayMultiplierBp)}`);
  if (job.bankHolidayMultiplierBp) parts.push(`Bank holidays ${formatMultiplier(job.bankHolidayMultiplierBp)}`);
  if (job.nightMultiplierBp) parts.push(`Nights ${hhmm(job.nightStartMins)}–${hhmm(job.nightEndMins)} ${formatMultiplier(job.nightMultiplierBp)}`);
  if (job.overtimeAfterMins) parts.push(`Over ${job.overtimeAfterMins / 60} h/week ${formatMultiplier(job.overtimeMultiplierBp)}`);
  return parts.length ? parts.join(' · ') : 'None';
}
