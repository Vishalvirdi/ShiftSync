import { useEffect, useId, useRef } from 'react';
import { Spinner } from './Loader.jsx';

// Modal confirm built on <dialog>: focus is trapped, Esc and the backdrop cancel.
export default function ConfirmDialog({
  open, title, message, icon: Icon, confirmLabel, busyLabel = 'Working…', busy = false, danger = false, onConfirm, onCancel, children,
}) {
  const ref = useRef(null);
  // Unique per dialog: several can be on a page, and each must announce its own title.
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault(); // Esc: let React state close it
        if (!busy) onCancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) onCancel(); // click on the backdrop
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-outline bg-surface-card p-0 shadow-xl backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm open:animate-page-in"
    >
      <div className="space-y-5 p-6">
        <div className="flex items-start gap-4">
          {Icon && (
            <span className={`grid size-11 shrink-0 place-items-center rounded-full ${danger ? 'bg-error-container text-error' : 'bg-primary-container text-primary'}`}>
              <Icon size={20} />
            </span>
          )}
          <div className="space-y-1">
            <h2 id={titleId} className="text-lg font-semibold">
              {title}
            </h2>
            <p className="text-sm text-slate-500">{message}</p>
          </div>
        </div>
        {children}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy} autoFocus>
            Cancel
          </button>
          <button
            type="button"
            className={`btn-primary ${danger ? 'bg-error hover:bg-error/90' : ''}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? (
              <>
                <Spinner /> {busyLabel}
              </>
            ) : (
              confirmLabel
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
