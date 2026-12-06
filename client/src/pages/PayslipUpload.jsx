import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowLeft, FileX, Lock, ScanText, Upload } from 'lucide-react';
import { useApi } from '../lib/useApi.js';
import { jobColor } from '../lib/jobs.js';
import { ACCEPT, MAX_UPLOAD_BYTES, uploadPayslip } from '../lib/payslips.js';
import { ErrorBanner, Field, JobDot } from '../components/ui.jsx';
import { PageLoader } from '../components/Loader.jsx';

export default function PayslipUpload() {
  const navigate = useNavigate();
  const jobs = useApi('/jobs');
  const [jobId, setJobId] = useState('');
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [failed, setFailed] = useState(null);
  const [reading, setReading] = useState(false);
  const fileInput = useRef(null);

  if (jobs.loading) return <PageLoader label="Loading…" />;
  if (jobs.error) return <ErrorBanner error={jobs.error} />;
  const list = jobs.data.jobs;
  const selectedJob = jobId || list[0]?.id || '';

  async function submit(e) {
    e.preventDefault();
    const errs = {};
    if (!selectedJob) errs.jobId = 'Add a job first';
    if (!file) errs.file = 'Choose a payslip file';
    else if (file.size > MAX_UPLOAD_BYTES) errs.file = 'That file is bigger than 5 MB';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setReading(true);
    setFailed(null);
    try {
      const payslip = await uploadPayslip({ jobId: selectedJob, file });
      navigate(`/payslips/${payslip.id}`, { replace: true });
    } catch (err) {
      setReading(false);
      if (err.details?.length) setErrors(err.fieldErrors);
      else setFailed(err);
    }
  }

  function tryAgain() {
    setFailed(null);
    setFile(null);
    if (fileInput.current) fileInput.current.value = '';
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header className="flex items-center gap-3">
        <Link to="/payslips" aria-label="Back" className="btn-secondary p-2">
          <ArrowLeft size={18} />
        </Link>
        <h1 className="text-xl font-semibold">Upload payslip</h1>
      </header>

      {reading ? (
        <div className="card space-y-4 py-8 text-center" role="status">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-primary-container text-primary">
            <ScanText size={22} />
          </span>
          <p className="text-lg font-semibold">Reading your payslip…</p>
          <div className="mx-auto h-1.5 w-48 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full w-1/3 animate-indeterminate rounded-full bg-primary" />
          </div>
          <p className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
            {file?.name} · <Lock size={12} /> Encrypted when saved
          </p>
        </div>
      ) : failed ? (
        <div className="space-y-4 rounded-2xl bg-error-container p-6 text-center" role="alert">
          <FileX size={28} className="mx-auto text-error" />
          <div>
            <p className="text-lg font-semibold text-error">We couldn't read this payslip</p>
            <p className="mt-1 text-sm text-slate-700">{failed.message}</p>
          </div>
          <button type="button" className="btn-primary" onClick={tryAgain}>
            Try again
          </button>
        </div>
      ) : list.length === 0 ? (
        <div className="card text-sm">
          Add a job first, so ShiftSync knows which shifts to compare with.{' '}
          <Link to="/jobs/new" className="font-semibold text-primary">
            Add a job
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="card space-y-5" noValidate>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium text-slate-700">Job</legend>
            <div role="radiogroup" aria-label="Job" className="flex flex-wrap gap-2">
              {list.map((j) => {
                const selected = selectedJob === j.id;
                return (
                  <button
                    key={j.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setJobId(j.id)}
                    className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium ${
                      selected ? 'border-primary bg-primary-container text-primary' : 'border-outline bg-surface-card text-slate-700'
                    }`}
                  >
                    <JobDot color={jobColor(j)} /> {j.employer}
                  </button>
                );
              })}
            </div>
            {errors.jobId && <p className="text-xs font-medium text-error">{errors.jobId}</p>}
          </fieldset>

          <Field label="Payslip (PDF, JPEG or PNG, up to 5 MB)" htmlFor="payslipFile" error={errors.file}>
            <input
              ref={fileInput}
              id="payslipFile"
              type="file"
              accept={ACCEPT}
              className="input file:mr-3 file:rounded-lg file:border-0 file:bg-primary-container file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              aria-invalid={!!errors.file}
            />
          </Field>

          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            Your NI number and employer reference are blanked out before the text is read. Photos and scanned PDFs are read
            as pictures, so while ShiftSync uses Gemini's free tier, only upload made-up payslips.
          </p>

          <button type="submit" className="btn-primary w-full">
            <Upload size={16} /> Upload and read
          </button>
        </form>
      )}
    </div>
  );
}
