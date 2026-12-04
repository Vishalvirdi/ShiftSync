// Small shared pieces from the design system (design/README.md).

export function Field({ label, hint, error, children, htmlFor }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-slate-500">{hint}</p>}
      {error && (
        <p className="text-xs font-medium text-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function JobDot({ color, className = '' }) {
  return <span className={`inline-block size-2 shrink-0 rounded-full ${className}`} style={{ background: color }} />;
}

export function Badge({ tone = 'success', children }) {
  const tones = {
    success: 'bg-success text-green-700',
    warning: 'bg-warning text-amber-700',
    neutral: 'bg-slate-100 text-slate-600',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function ErrorBanner({ error }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-xl bg-error-container px-4 py-3 text-sm font-medium text-error">
      {error.message || String(error)}
    </div>
  );
}
