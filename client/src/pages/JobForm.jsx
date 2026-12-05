import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { parsePoundsToPence, parsePercentToBp, parseMultiplierToBp } from '../lib/money.js';
import { FREQUENCIES, PENSION_METHODS, paydayOptions, todayISO } from '../lib/jobs.js';
import { Field, ErrorBanner } from '../components/ui.jsx';
import { PageLoader, Spinner } from '../components/Loader.jsx';

const EMPTY = {
  employer: '',
  title: '',
  startDate: todayISO(),
  endDate: '',
  payFrequency: 'WEEKLY',
  paydayRule: '',
  arrearsPeriods: '0',
  rate: '',
  taxCode: '1257L',
  pensionMethod: 'NONE',
  pensionPercent: '',
  // Extra pay (optional)
  sundayOn: false, sunday: '1.5',
  bankHolidayOn: false, bankHoliday: '2',
  nightOn: false, night: '1.25', nightStart: '22:00', nightEnd: '06:00',
  overtimeOn: false, overtimeHours: '40', overtime: '1.5',
};

const minsToTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const timeToMins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const bpToText = (bp) => String(bp / 10_000);

// Stored job -> form strings for the extras.
function extrasToForm(job) {
  return {
    sundayOn: !!job.sundayMultiplierBp, sunday: job.sundayMultiplierBp ? bpToText(job.sundayMultiplierBp) : EMPTY.sunday,
    bankHolidayOn: !!job.bankHolidayMultiplierBp,
    bankHoliday: job.bankHolidayMultiplierBp ? bpToText(job.bankHolidayMultiplierBp) : EMPTY.bankHoliday,
    nightOn: !!job.nightMultiplierBp, night: job.nightMultiplierBp ? bpToText(job.nightMultiplierBp) : EMPTY.night,
    nightStart: job.nightStartMins != null ? minsToTime(job.nightStartMins) : EMPTY.nightStart,
    nightEnd: job.nightEndMins != null ? minsToTime(job.nightEndMins) : EMPTY.nightEnd,
    overtimeOn: !!job.overtimeAfterMins,
    overtimeHours: job.overtimeAfterMins ? String(job.overtimeAfterMins / 60) : EMPTY.overtimeHours,
    overtime: job.overtimeMultiplierBp ? bpToText(job.overtimeMultiplierBp) : EMPTY.overtime,
  };
}

// Form strings -> API fields, collecting errors for bad input.
function extrasToBody(form, errors) {
  const mult = (on, text, key) => {
    if (!on) return null;
    const bp = parseMultiplierToBp(text);
    if (bp == null || bp < 10_000 || bp > 30_000) errors[key] = 'Enter a multiplier from 1 to 3, like 1.5';
    return bp;
  };
  const otHundredths = parsePoundsToPence(form.overtimeHours); // "37.5" -> 3750, parsed as text
  if (form.overtimeOn && (otHundredths == null || otHundredths < 100)) errors.overtimeAfterMins = 'Enter hours a week, like 40';
  return {
    sundayMultiplierBp: mult(form.sundayOn, form.sunday, 'sundayMultiplierBp'),
    bankHolidayMultiplierBp: mult(form.bankHolidayOn, form.bankHoliday, 'bankHolidayMultiplierBp'),
    nightMultiplierBp: mult(form.nightOn, form.night, 'nightMultiplierBp'),
    nightStartMins: form.nightOn ? timeToMins(form.nightStart) : null,
    nightEndMins: form.nightOn ? timeToMins(form.nightEnd) : null,
    overtimeAfterMins: form.overtimeOn && otHundredths != null ? Math.round((otHundredths * 60) / 100) : null,
    overtimeMultiplierBp: mult(form.overtimeOn, form.overtime, 'overtimeMultiplierBp'),
  };
}

export default function JobForm() {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [form, setForm] = useState(isEdit ? null : EMPTY);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isEdit) return;
    api(`/jobs/${id}`)
      .then(({ job }) =>
        setForm({
          ...EMPTY,
          ...job,
          endDate: job.endDate ?? '',
          paydayRule: job.paydayRule ?? '',
          arrearsPeriods: String(job.arrearsPeriods),
          pensionPercent: job.pensionPercentBp ? String(job.pensionPercentBp / 100) : '',
          ...extrasToForm(job),
        }),
      )
      .catch(setError);
  }, [id, isEdit]);

  if (!form) {
    return error ? <ErrorBanner error={error} /> : <PageLoader label="Loading job…" />;
  }

  const set = (k) => (e) => {
    const value = e.target.value;
    setForm((f) => ({
      ...f,
      [k]: value,
      // The payday options depend on the frequency, so reset the rule when it changes.
      ...(k === 'payFrequency' && { paydayRule: '' }),
      ...(k === 'pensionMethod' && value === 'NONE' && { pensionPercent: '' }),
    }));
  };

  async function submit(e) {
    e.preventDefault();
    const local = {};
    const ratePence = parsePoundsToPence(form.rate);
    if (!isEdit && ratePence == null) local.initialRatePence = 'Enter a rate like 12.71';
    const pensionPercentBp = form.pensionMethod === 'NONE' ? 0 : parsePercentToBp(form.pensionPercent || '0');
    if (pensionPercentBp == null) local.pensionPercentBp = 'Enter a percentage like 5';
    const extras = extrasToBody(form, local);
    if (Object.keys(local).length) return setErrors(local);

    const body = {
      employer: form.employer,
      title: form.title,
      startDate: form.startDate,
      endDate: form.endDate || null,
      payFrequency: form.payFrequency,
      paydayRule: form.paydayRule || null,
      arrearsPeriods: Number(form.arrearsPeriods),
      taxCode: form.taxCode,
      pensionMethod: form.pensionMethod,
      pensionPercentBp,
      ...extras,
      ...(!isEdit && { initialRatePence: ratePence }),
    };

    setBusy(true);
    setErrors({});
    setError(null);
    try {
      const { job } = await api(isEdit ? `/jobs/${id}` : '/jobs', { method: isEdit ? 'PATCH' : 'POST', body });
      await refresh(); // active job count in the sidebar
      navigate(`/jobs/${job.id}`);
    } catch (err) {
      setErrors(err.fieldErrors || {});
      if (!err.details?.length) setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete ${form.employer} and all its pay rates? This can't be undone.`)) return;
    try {
      await api(`/jobs/${id}`, { method: 'DELETE' });
      await refresh();
      navigate('/jobs');
    } catch (err) {
      setError(err);
    }
  }

  const input = (k, props = {}) => (
    <input id={k} className="input" value={form[k]} onChange={set(k)} aria-invalid={!!errors[k]} {...props} />
  );

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <header className="flex items-center gap-3">
        <Link to={isEdit ? `/jobs/${id}` : '/jobs'} aria-label="Back" className="btn-secondary p-2">
          <ArrowLeft size={18} />
        </Link>
        <h1 className="text-2xl font-semibold">{isEdit ? 'Edit job' : 'Add job'}</h1>
      </header>

      <form onSubmit={submit} className="card space-y-5 p-5" noValidate>
        <ErrorBanner error={error} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Employer" htmlFor="employer" error={errors.employer}>
            {input('employer', { placeholder: 'e.g. Café Rosa' })}
          </Field>
          <Field label="Job title" htmlFor="title" error={errors.title}>
            {input('title', { placeholder: 'e.g. Barista' })}
          </Field>
          <Field label="Start date" htmlFor="startDate" error={errors.startDate}>
            {input('startDate', { type: 'date' })}
          </Field>
          <Field label="End date (optional)" htmlFor="endDate" hint="Leave empty if you still work here." error={errors.endDate}>
            {input('endDate', { type: 'date' })}
          </Field>
        </div>

        {!isEdit && (
          <Field label="Hourly rate (£)" htmlFor="rate" hint="Your rate from the start date. Pay rises are added later." error={errors.initialRatePence}>
            {input('rate', { inputMode: 'decimal', placeholder: '12.71' })}
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pay frequency" htmlFor="payFrequency" error={errors.payFrequency}>
            <select id="payFrequency" className="input" value={form.payFrequency} onChange={set('payFrequency')}>
              {FREQUENCIES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Payday" htmlFor="paydayRule" error={errors.paydayRule}>
            <select id="paydayRule" className="input" value={form.paydayRule} onChange={set('paydayRule')} aria-invalid={!!errors.paydayRule}>
              <option value="">Not sure yet</option>
              {paydayOptions(form.payFrequency).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Paid how many periods behind?" htmlFor="arrearsPeriods" hint="Many hourly jobs pay a week or a month after you work." error={errors.arrearsPeriods}>
            <select id="arrearsPeriods" className="input" value={form.arrearsPeriods} onChange={set('arrearsPeriods')}>
              {[0, 1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Same period' : `${n} period${n > 1 ? 's' : ''} behind`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tax code" htmlFor="taxCode" hint="On your payslip, e.g. 1257L or BR." error={errors.taxCode}>
            {input('taxCode', { autoCapitalize: 'characters' })}
          </Field>
          <Field label="Pension" htmlFor="pensionMethod" error={errors.pensionMethod}>
            <select id="pensionMethod" className="input" value={form.pensionMethod} onChange={set('pensionMethod')}>
              {PENSION_METHODS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          {form.pensionMethod !== 'NONE' && (
            <Field label="Your pension %" htmlFor="pensionPercent" error={errors.pensionPercentBp}>
              {input('pensionPercent', { inputMode: 'decimal', placeholder: '5' })}
            </Field>
          )}
        </div>

        <ExtraPay form={form} setForm={setForm} errors={errors} />

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-between">
          {isEdit ? (
            <button type="button" onClick={remove} className="btn-secondary text-error">
              Delete job
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? (
              <>
                <Spinner /> Saving…
              </>
            ) : (
              'Save job'
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

// "Extra pay (optional)": Sunday, bank holiday, night and overtime multipliers.
function ExtraPay({ form, setForm, errors }) {
  const toggle = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.checked }));
  const text = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const anyOn = form.sundayOn || form.bankHolidayOn || form.nightOn || form.overtimeOn;

  const multInput = (k, errKey, label) => (
    <Field label={label} htmlFor={k} error={errors[errKey]}>
      <input id={k} inputMode="decimal" className="input" value={form[k]} onChange={text(k)} aria-invalid={!!errors[errKey]} />
    </Field>
  );

  return (
    <details className="group space-y-3" open={anyOn}>
      <summary className="cursor-pointer list-none text-sm font-semibold text-slate-700">
        Extra pay (optional) <span className="font-normal text-slate-500">· Sundays, bank holidays, nights, overtime</span>
      </summary>
      <div className="mt-3 space-y-3">
        <ExtraRow checked={form.sundayOn} onToggle={toggle('sundayOn')} label="Sunday pay">
          {multInput('sunday', 'sundayMultiplierBp', 'Sunday multiplier (×)')}
        </ExtraRow>
        <ExtraRow checked={form.bankHolidayOn} onToggle={toggle('bankHolidayOn')} label="Bank holiday pay" hint="England and Wales bank holidays, from GOV.UK.">
          {multInput('bankHoliday', 'bankHolidayMultiplierBp', 'Bank holiday multiplier (×)')}
        </ExtraRow>
        <ExtraRow checked={form.nightOn} onToggle={toggle('nightOn')} label="Night pay">
          <div className="grid grid-cols-3 gap-2">
            {multInput('night', 'nightMultiplierBp', 'Multiplier (×)')}
            <Field label="From" htmlFor="nightStart" error={errors.nightStartMins}>
              <input id="nightStart" type="time" className="input" value={form.nightStart} onChange={text('nightStart')} />
            </Field>
            <Field label="Until" htmlFor="nightEnd" error={errors.nightEndMins}>
              <input id="nightEnd" type="time" className="input" value={form.nightEnd} onChange={text('nightEnd')} />
            </Field>
          </div>
        </ExtraRow>
        <ExtraRow checked={form.overtimeOn} onToggle={toggle('overtimeOn')} label="Overtime" hint="Counted Monday to Sunday, for this job only.">
          <div className="grid grid-cols-2 gap-2">
            <Field label="After (hours a week)" htmlFor="overtimeHours" error={errors.overtimeAfterMins}>
              <input id="overtimeHours" inputMode="decimal" className="input" value={form.overtimeHours} onChange={text('overtimeHours')} />
            </Field>
            {multInput('overtime', 'overtimeMultiplierBp', 'Multiplier (×)')}
          </div>
        </ExtraRow>
        <p className="text-xs text-slate-500">If more than one applies at the same time, the highest is used; they don't add up.</p>
      </div>
    </details>
  );
}

// Top-level so React keeps the same inputs between renders (focus isn't lost while typing).
function ExtraRow({ checked, onToggle, label, hint, children }) {
  return (
    <div className="space-y-2 rounded-xl border border-outline p-3">
      <label className="flex items-center justify-between gap-3 text-sm font-medium text-slate-700">
        {label}
        <input type="checkbox" className="size-5 accent-primary" checked={checked} onChange={onToggle} />
      </label>
      {checked && children}
      {checked && hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
