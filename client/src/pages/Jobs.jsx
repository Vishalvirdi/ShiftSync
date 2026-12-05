import { Link } from 'react-router';
import { Plus, BriefcaseBusiness } from 'lucide-react';
import { useApi } from '../lib/useApi.js';
import { formatPence, formatPenceWhole } from '../lib/money.js';
import { formatHours } from '../lib/time.js';
import { jobColor, frequencyLabel, formatMonthYear } from '../lib/jobs.js';
import { JobDot, ErrorBanner } from '../components/ui.jsx';
import { PageLoader } from '../components/Loader.jsx';

export default function Jobs() {
  const { data, error, loading } = useApi('/jobs');
  const jobs = data?.jobs ?? [];
  const current = jobs.filter((j) => j.status === 'CURRENT');
  const past = jobs.filter((j) => j.status === 'PAST');

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Jobs</h1>
        <Link to="/jobs/new" className="btn-primary">
          <Plus size={16} /> Add job
        </Link>
      </header>

      <ErrorBanner error={error} />
      {loading && <PageLoader label="Loading your jobs…" />}

      {!loading && !error && jobs.length === 0 && (
        <section className="card flex flex-col items-center px-6 py-10 text-center">
          <span className="mb-4 grid size-12 place-items-center rounded-full bg-primary-container text-primary">
            <BriefcaseBusiness size={22} />
          </span>
          <h2 className="text-lg font-semibold">No jobs yet</h2>
          <p className="mt-1 max-w-xs text-sm text-slate-500">
            Add each place you work, with its pay rate, so ShiftSync can work out your pay.
          </p>
          <Link to="/jobs/new" className="btn-primary mt-5 w-full max-w-xs">
            <Plus size={16} /> Add your first job
          </Link>
        </section>
      )}

      {current.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Current jobs</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {current.map((job) => (
              <article key={job.id} className="card space-y-3" aria-label={job.employer}>
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/jobs/${job.id}`} className="min-w-0">
                    <h3 className="flex items-center gap-2 font-semibold">
                      <JobDot color={jobColor(job)} /> <span className="truncate">{job.employer}</span>
                    </h3>
                    <p className="text-sm text-slate-500">
                      {job.title} · Since {formatMonthYear(job.startDate)}
                    </p>
                  </Link>
                  <Link to={`/jobs/${job.id}/edit`} className="btn-secondary px-3 py-1.5 text-xs">
                    Edit
                  </Link>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Rate</dt>
                    <dd className="font-semibold">{formatPence(job.currentRatePence)}/h</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Pay cycle</dt>
                    <dd className="font-semibold">{frequencyLabel(job.payFrequency)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">This month</dt>
                    <dd className="font-semibold">{formatHours(job.stats.thisMonthMinutes)}</dd>
                  </div>
                </dl>
                <p className="border-t border-outline pt-2 text-xs text-slate-500" data-testid="job-totals">
                  <JobTotals stats={job.stats} />
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Past jobs</h2>
          <ol className="space-y-3 border-l-2 border-outline pl-4">
            {past.map((job) => (
              <li key={job.id} className="relative">
                <span className="absolute top-5 -left-[1.4rem] size-2.5 rounded-full ring-2 ring-surface" style={{ backgroundColor: jobColor(job) }} />
                <Link to={`/jobs/${job.id}`} className="card block">
                  <h3 className="font-semibold">
                    {job.employer} – {job.title}
                  </h3>
                  <p className="text-sm text-slate-500">
                    {formatMonthYear(job.startDate)} – {formatMonthYear(job.endDate)}
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-700" data-testid="job-totals">
                    <JobTotals stats={job.stats} />
                  </p>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

// "412 h · £4,890 earned · avg £11.87/h", worked so far (planned shifts don't count).
function JobTotals({ stats }) {
  if (!stats?.shiftCount) return 'No shifts logged yet';
  return `${formatHours(stats.minutes)} · ${formatPenceWhole(stats.grossPence)} earned · avg ${formatPence(stats.avgRatePence)}/h`;
}
