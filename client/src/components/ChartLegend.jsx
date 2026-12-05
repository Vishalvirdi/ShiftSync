import { JOB_HEX } from '../lib/jobs.js';

// Legend for 2+ series (none for one). Kept out of charts.jsx so it doesn't pull in Recharts.
export function Legend({ items }) {
  if (items.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600" aria-label="Legend">
      {items.map((i) => (
        <li key={i.id} className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: JOB_HEX[i.colorIndex % JOB_HEX.length] }} />
          {i.employer}
        </li>
      ))}
    </ul>
  );
}
