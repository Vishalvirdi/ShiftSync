import { NavLink, Outlet, useLocation } from 'react-router';
import { RouteProgress } from './Loader.jsx';
import { ShiftSheetProvider, useShiftSheet } from '../shifts/ShiftSheetContext.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { Home, CalendarDays, ReceiptText, BriefcaseBusiness, Ellipsis, Plus, Clock3, PiggyBank, Landmark } from 'lucide-react';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/shifts', label: 'Shifts', icon: CalendarDays },
  { to: '/payslips', label: 'Payslips', icon: ReceiptText },
  { to: '/jobs', label: 'Jobs', icon: BriefcaseBusiness },
  // Phones have room for five tabs: Pension is reached from More there.
  { to: '/pension', label: 'Pension', icon: PiggyBank, desktopOnly: true },
  { to: '/tax-check', label: 'Tax check', icon: Landmark, desktopOnly: true },
  { to: '/more', label: 'More', icon: Ellipsis },
];

export default function AppShell() {
  return (
    <ShiftSheetProvider>
      <Shell />
    </ShiftSheetProvider>
  );
}

function Shell() {
  const { user } = useAuth();
  const { openAdd } = useShiftSheet();
  const { pathname } = useLocation();
  return (
    <div className="min-h-dvh md:flex">
      <RouteProgress routeKey={pathname} />
      {/* Desktop sidebar */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-outline bg-surface-card p-4 md:flex">
        <div className="mb-5 flex items-center gap-2 px-1">
          <span className="grid size-7 place-items-center rounded-lg bg-primary text-white">
            <Clock3 size={16} strokeWidth={2.5} />
          </span>
          <span className="font-semibold">ShiftSync</span>
        </div>
        <button type="button" className="btn-primary mb-4 w-full rounded-full" onClick={() => openAdd()}>
          <Plus size={16} /> Shift
        </button>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                  isActive ? 'bg-primary-container text-primary' : 'text-slate-700 hover:bg-slate-100'
                }`
              }
            >
              <Icon size={16} /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-3 border-t border-outline pt-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-container text-sm font-semibold text-primary">
            {user.email[0].toUpperCase()}
          </span>
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium">{user.email}</p>
            <p className="text-xs text-slate-500">
              {user.activeJobs} active job{user.activeJobs === 1 ? '' : 's'}
            </p>
          </div>
        </div>
      </aside>

      {/* Bottom padding on mobile keeps the last card clear of the tab bar and the + Shift button. */}
      <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-[calc(9.5rem+env(safe-area-inset-bottom))] md:px-8 md:pb-8">
        <div key={pathname} className="animate-page-in">
          <Outlet />
        </div>
      </main>

      {/* Mobile FAB */}
      <button
        type="button"
        aria-label="Add shift"
        onClick={() => openAdd()}
        className="btn-primary fixed right-[calc(1rem+env(safe-area-inset-right))] bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 rounded-full px-5 py-3 whitespace-nowrap shadow-lg shadow-primary/30 md:hidden"
      >
        <Plus size={16} /> Shift
      </button>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-outline bg-surface-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {NAV.filter((n) => !n.desktopOnly).map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${
                isActive ? 'text-primary' : 'text-slate-500'
              }`
            }
          >
            <Icon size={20} /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
