import {
  BookOpen,
  Clock,
  Database,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { AdminView } from '../types/exam';
import { AppLogo } from './AppLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface AdminShellProps {
  activeView: AdminView;
  onNavigate: (view: AdminView) => void;
  ownerEmail: string;
  counts: {
    users: number;
    special: number;
    logins: number;
    exams: number;
  };
  isRefreshing: boolean;
  lastSyncedLabel: string | null;
  onRefresh: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: AdminView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'Users', icon: Users },
  { id: 'special', label: 'Special Logins', icon: KeyRound },
  { id: 'logins', label: 'Login Activity', icon: Clock },
  { id: 'content', label: 'Exams & Scores', icon: BookOpen },
  { id: 'database', label: 'Firebase Database', icon: Database },
];

export function AdminShell({
  activeView,
  onNavigate,
  ownerEmail,
  counts,
  isRefreshing,
  lastSyncedLabel,
  onRefresh,
  onSignOut,
  children,
}: AdminShellProps) {
  const getCountBadge = (id: AdminView): number | null => {
    switch (id) {
      case 'users':
        return counts.users;
      case 'special':
        return counts.special;
      case 'logins':
        return counts.logins;
      case 'content':
        return counts.exams;
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen flex bg-[#08070D] text-[#F5F3FF]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-violet-300/15 bg-[#0C0915] sticky top-0 h-screen">
        <div className="p-5 border-b border-violet-300/12 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="flex items-center gap-2 cursor-pointer"
          >
            <AppLogo size="sm" showName={true} />
          </button>
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
            Admin
          </span>
        </div>

        <nav className="flex-1 p-3.5 space-y-1 overflow-y-auto" aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            const badge = getCountBadge(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-violet-600/28 text-white border border-violet-400/40 shadow-[0_0_20px_-8px_rgba(139,92,246,0.75)]'
                    : 'text-[#A9A0C4] hover:text-white hover:bg-white/5 border border-transparent'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 ${active ? 'text-violet-300' : ''}`} />
                  {item.label}
                </span>
                {badge !== null && (
                  <span
                    className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/15 text-white' : 'text-[#8F86AD]'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer: Owner Identity & Sign Out */}
        <div className="p-4 border-t border-violet-300/12 space-y-3 bg-[#090710]">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-full bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-mono uppercase text-emerald-300 leading-tight">
                Verified Admin
              </p>
              <p className="text-xs text-[#C4BDD6] truncate mt-0.5" title={ownerEmail}>
                {ownerEmail}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <PWAInstallButton variant="admin" fullWidth={true} />
            <a
              href="/student/"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost-dark w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Student App
            </a>
            <button
              type="button"
              onClick={onSignOut}
              className="btn-ghost-dark w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 obsidian-canvas">
        {/* Top Utility Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 lg:px-8 border-b border-violet-300/15 bg-[#09090E]/82 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden flex items-center gap-2">
              <AppLogo size="sm" showName={false} />
              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
                Admin
              </span>
            </div>
            <h1 className="font-display text-lg sm:text-xl font-semibold text-white truncate">
              {NAV_ITEMS.find((i) => i.id === activeView)?.label || 'Admin Console'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {lastSyncedLabel && (
              <span className="hidden sm:inline font-mono text-[11px] text-[#948BB0] mr-1">
                Synced {lastSyncedLabel}
              </span>
            )}
            <div className="lg:hidden">
              <PWAInstallButton variant="admin" compact={true} />
            </div>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="btn-violet inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="lg:hidden btn-ghost-dark p-1.5 rounded-md cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Horizontal Tab Navigation */}
        <nav
          className="lg:hidden border-b border-violet-300/12 bg-[#0C0915] px-3 flex items-center gap-1 overflow-x-auto"
          aria-label="Mobile admin navigation"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`py-2.5 px-2.5 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-violet-400 text-white'
                    : 'border-transparent text-[#A9A0C4]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
