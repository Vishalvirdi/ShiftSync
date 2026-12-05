import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { FileText, Lock, Upload } from 'lucide-react';
import { useApi } from '../lib/useApi.js';
import { formatPence } from '../lib/money.js';
import { formatDate, jobColor, todayISO } from '../lib/jobs.js';
import { payslipStatus, taxYearLabel, taxYearStartOf } from '../lib/payslips.js';
import { Badge, ErrorBanner, JobDot } from '../components/ui.jsx';
import { PageLoader } from '../components/Loader.jsx';

export default function Payslips() {
  const thisYear = taxYearStartOf(todayISO());
  const [year, setYear] = useState(String(thisYear));
  const [jobId, setJobId] = useState('');
  const query = new URLSearchParams({ ...(year && { taxYear: year }), ...(jobId && { jobId }) }).toString();
  const slips = useApi(`/payslips${query ? `?${query}` : ''}`);
  const jobs = useApi('/jobs');

  const jobById = useMemo(() => new Map((jobs.data?.jobs ?? []).map((j) => [j.id, j])), [jobs.data]);
  const years = Array.from({ length: 6 }, (_, i) => thisYear - i);

  return (
    <div className="max-w-4xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Payslips</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
            <Lock size={14} /> Checked against your logged shifts and stored encrypted.
          </p>
        </div>
        <Link to="/payslips/upload" className="btn-primary">
          <Upload size={16} /> Upload payslip
        </Link>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="taxYear" className="sr-only">
          Tax year
        </label>
        <select id="taxYear" className="input w-auto" value={year} onChange={(e) => setYear(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              Tax year {taxYearLabel(y)}
            </option>
          ))}
          <option value="">All tax years</option>
        </select>
        {jobs.data?.jobs.length > 1 && (
          <div role="radiogroup" aria-label="Job" className="flex flex-wrap gap-2">
            {[{ id: '', employer: 'All jobs' }, ...jobs.data.jobs].map((j) => {
              const selected = jobId === j.id;
              return (
                <button
                  key={j.id || 'all'}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setJobId(j.id)}
                  className={`flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium ${
                    selected ? 'border-primary bg-primary-container text-primary' : 'border-outline bg-surface-card text-slate-700'
                  }`}
                >
                  {j.id && <JobDot color={jobColor(j)} />} {j.employer}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {slips.loading || jobs.loading ? (
        <PageLoader label="Loading payslips…" />
      ) : slips.error ? (
        <ErrorBanner error={slips.error} />
      ) : slips.data.payslips.length === 0 ? (
        <div className="card flex flex-col items-center py-10 text-center">
          <span className="mb-4 grid size-12 place-items-center rounded-full bg-primary-container text-primary">
            <FileText size={22} />
          </span>
          <h2 className="text-lg font-semibold">No payslips {year ? `in ${taxYearLabel(Number(year))}` : 'yet'}</h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500">
            Upload a PDF or a photo. ShiftSync reads the figures, you check them, and it compares them with your shifts.
          </p>
        </div>
      ) : (
        <PayslipList payslips={slips.data.payslips} jobById={jobById} />
      )}
    </div>
  );
}

function PayslipList({ payslips, jobById }) {
  return (
    <>
      {/* Phones: cards */}
      <ul className="space-y-3 md:hidden" aria-label="Payslips">
        {payslips.map((p) => {
          const job = jobById.get(p.jobId);
          const status = payslipStatus(p);
          return (
            <li key={p.id}>
              <Link to={`/payslips/${p.id}`} className="card block space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="flex min-w-0 items-center gap-2 font-semibold">
                    <JobDot color={job ? jobColor(job) : '#94a3b8'} /> <span className="truncate">{job?.employer ?? 'Job'}</span>
                  </p>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>
                <p className="text-sm text-slate-500">{p.payDate ? `Paid ${formatDate(p.payDate)}` : p.fileName}</p>
                <dl className="grid grid-cols-2 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Gross</dt>
                    <dd className="font-semibold">{formatPence(p.grossPence)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Net</dt>
                    <dd className="font-semibold">{formatPence(p.netPence)}</dd>
                  </div>
                </dl>
              </Link>
            </li>
          );
        })}
      </ul>

      {/* Desktop: table */}
      <div className="card hidden overflow-hidden p-0 md:block">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Pay date</th>
              <th className="px-4 py-3 font-medium">Job</th>
              <th className="px-4 py-3 text-right font-medium">Gross</th>
              <th className="px-4 py-3 text-right font-medium">Net</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline">
            {payslips.map((p) => {
              const job = jobById.get(p.jobId);
              const status = payslipStatus(p);
              return (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link to={`/payslips/${p.id}`} className="font-medium text-primary hover:underline">
                      {p.payDate ? formatDate(p.payDate) : p.fileName}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2">
                      <JobDot color={job ? jobColor(job) : '#94a3b8'} /> {job?.employer ?? '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatPence(p.grossPence)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatPence(p.netPence)}</td>
                  <td className="px-4 py-3">
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
