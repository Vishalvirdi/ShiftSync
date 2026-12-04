import { useEffect, useState } from 'react';
import { CalendarCheck, Plus } from 'lucide-react';

export default function Home() {
  const [api, setApi] = useState('checking');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d) => setApi(d.status))
      .catch(() => setApi('offline'));
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Hi there</h1>

      {/* Empty state from design: "Home — No Shifts Yet" */}
      <section className="card flex flex-col items-center px-6 py-10 text-center">
        <span className="mb-4 grid size-12 place-items-center rounded-full bg-primary-container text-primary">
          <CalendarCheck size={22} />
        </span>
        <h2 className="text-lg font-semibold">No shifts logged yet</h2>
        <p className="mt-1 max-w-xs text-sm text-slate-500">
          Log your first shift to see your hours, expected pay, and next payday forecast.
        </p>
        <button type="button" className="btn-primary mt-5 w-full max-w-xs">
          <Plus size={16} /> Add your first shift
        </button>
      </section>

      <p className="text-xs text-slate-500" data-testid="api-status">
        API: {api}
      </p>
    </div>
  );
}
