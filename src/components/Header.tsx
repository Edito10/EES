import type { AppView } from '../types/exam';
import { AppLogo } from './AppLogo';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  hasActiveExam: boolean;
  onStartUpload: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'generate', label: 'Generate' },
  { id: 'paper', label: 'Exam Paper' },
  { id: 'practice', label: 'Practice' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'library', label: 'Library' },
];

export function Header({ activeView, onNavigate, hasActiveExam, onStartUpload }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#09090E]/82 backdrop-blur-md border-b border-violet-300/15 print:hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onNavigate('generate')}
          aria-label="EDWARDS ESCALE home"
          className="whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090E] rounded-md"
        >
          <AppLogo size="sm" showName={true} />
        </button>

        <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            const isDisabled = (item.id === 'paper' || item.id === 'practice') && !hasActiveExam;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                disabled={isDisabled}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090E] rounded-sm ${
                  isDisabled
                    ? 'text-violet-200/25 cursor-not-allowed'
                    : isActive
                      ? 'text-white'
                      : 'text-[#B4ABCE] hover:text-white'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                {item.label}
                {isActive && (
                  <span
                    className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-gradient-to-r from-violet-500 via-purple-400 to-fuchsia-400 shadow-[0_0_12px_rgba(139,92,246,0.9)]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onStartUpload}
            className="btn-violet px-4 py-2 text-sm font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090E]"
          >
            Upload PDF
          </button>
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav
        className="md:hidden border-t border-violet-300/12 px-4 flex items-center justify-between gap-2 overflow-x-auto"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          const isDisabled = (item.id === 'paper' || item.id === 'practice') && !hasActiveExam;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              disabled={isDisabled}
              className={`py-2.5 px-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                isDisabled
                  ? 'border-transparent text-violet-200/25'
                  : isActive
                    ? 'border-violet-400 text-white'
                    : 'border-transparent text-[#B4ABCE]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
