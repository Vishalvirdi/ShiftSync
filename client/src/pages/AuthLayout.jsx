import { Clock3 } from 'lucide-react';

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-white">
            <Clock3 size={18} strokeWidth={2.5} />
          </span>
          <span className="text-lg font-semibold">ShiftSync</span>
        </div>
        <div className="card space-y-5 p-6">
          <div>
            <h1 className="text-xl font-semibold">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
