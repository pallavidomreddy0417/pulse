import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext.jsx';
import { classNames, initials } from '../lib/format.js';
import { Logo } from './Brand.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/runs', label: 'Runs & reports', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function SidebarLink({ item, onNavigate }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        classNames(
          'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
          isActive ? 'bg-white/10 text-white shadow-inner' : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={classNames('h-[18px] w-[18px]', isActive ? 'text-indigo-300' : 'text-slate-500 group-hover:text-slate-300')} />
          <span className="flex-1">{item.label}</span>
          {isActive ? <ChevronRight className="h-3.5 w-3.5 text-indigo-300/70" /> : null}
        </>
      )}
    </NavLink>
  );
}

function Sidebar({ onNavigate }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center px-5">
        <Logo dark />
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 pt-3">
        <p className="px-3 pb-2 pt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Workspace</p>
        {NAV_ITEMS.map((item) => (
          <SidebarLink key={item.to} item={item} onNavigate={onNavigate} />
        ))}
        {user?.role === 'admin' ? (
          <>
            <p className="px-3 pb-2 pt-5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Admin</p>
            <SidebarLink item={{ to: '/admin', label: 'Users & access', icon: ShieldCheck }} onNavigate={onNavigate} />
          </>
        ) : null}

        <div className="mt-6 rounded-xl border border-indigo-400/15 bg-gradient-to-br from-indigo-500/15 to-violet-500/5 p-3.5">
          <div className="flex items-center gap-2 text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span className="text-[11px] font-bold uppercase tracking-wider">Postman ready</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Import a v2.1 collection and Pulse generates tests, scenarios and reports automatically.
          </p>
        </div>
      </nav>

      <div className="border-t border-white/5 p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-200 ring-1 ring-inset ring-indigo-400/30">
            {initials(user?.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{user?.name}</p>
            <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
          </div>
          <button
            type="button"
            title="Sign out"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true);
              try {
                await logout();
                navigate('/login', { replace: true });
              } finally {
                setSigningOut(false);
              }
            }}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-white/5 hover:text-slate-200 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 px-3 text-[10px] text-slate-600">Pulse v1.0 · self-hosted</p>
      </div>
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-slate-50">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-white/5 bg-ink-900 lg:block">
        <Sidebar />
      </aside>

      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-ink-900 shadow-2xl animate-in">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/80 px-4 backdrop-blur-md lg:hidden">
          <Logo />
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-lg border border-slate-200 p-2 text-slate-600"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
