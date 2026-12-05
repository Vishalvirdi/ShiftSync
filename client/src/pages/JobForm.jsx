import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { parsePoundsToPence, parsePercentToBp } from '../lib/money.js';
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
};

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
