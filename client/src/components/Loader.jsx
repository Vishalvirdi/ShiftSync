import { Clock3 } from 'lucide-react';

// Small spinner for inside buttons.
export function Spinner({ size = 16, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`animate-spin ${className}`} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

// Branded page loader: the ShiftSync clock inside a spinning ring.
export function PageLoader({ label = 'Loading…', fullScreen = false }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-3 animate-page-in ${fullScreen ? 'min-h-dvh' : 'py-16'}`}
    >
      <div className="relative size-14">
        <svg viewBox="0 0 56 56" className="absolute inset-0 animate-spin" aria-hidden="true">
          <circle cx="28" cy="28" r="25" fill="none" stroke="var(--color-primary-container)" strokeWidth="4" />
          <path d="M28 3a25 25 0 0 1 25 25" fill="none" stroke="var(--color-primary)" strokeWidth="4" strokeLinecap="round" />
        </svg>
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-white animate-soft-pulse">
            <Clock3 size={17} strokeWidth={2.5} />
          </span>
        </span>
      </div>
      <p className="text-sm font-medium text-slate-500">{label}</p>
    </div>
  );
}

// Thin bar across the top that runs on every tab/page switch. key={pathname} restarts it.
export function RouteProgress({ routeKey }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5" aria-hidden="true">
      <div key={routeKey} className="h-full rounded-r-full bg-primary shadow-[0_0_8px_var(--color-primary)] animate-route-progress" />
    </div>
  );
}
