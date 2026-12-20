import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallBannerProps {
  variant: 'admin' | 'student';
}

export function PWAInstallBanner({ variant }: PWAInstallBannerProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const storageKey = `ees_install_banner_dismissed_${variant}`;

  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  const [showIOSModal, setShowIOSModal] = useState(false);

  if (isInstalled || dismissed) return null;
  if (!isInstallable && !isIOS) return null;

  const isAdmin = variant === 'admin';
  const title = isAdmin ? 'Install EE Admin' : 'Install EDWARDS ESCALE';
  const subtitle = isIOS
    ? 'Add to your iPhone or iPad Home Screen for full-screen access.'
    : 'Install this app on your device for instant launch and offline support.';
  const iconSrc = isAdmin ? '/icons/admin-192x192.png' : '/icons/student-192x192.png';

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(storageKey, '1');
    } catch {
      // ignore
    }
  };

  const handleAction = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setShowIOSModal(true);
    }
  };

  return (
    <>
      <div
        role="region"
        aria-label={`Install ${title}`}
        className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-40 rounded-2xl border border-violet-400/30 bg-[#120D22]/95 backdrop-blur-md p-3.5 shadow-[0_18px_45px_rgba(0,0,0,0.65)] flex items-center gap-3 print:hidden"
      >
        <img
          src={iconSrc}
          alt={title}
          className="w-11 h-11 rounded-xl border border-white/15 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white truncate">{title}</p>
          <p className="text-[11px] text-[#B4ABCE] leading-snug line-clamp-2">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleAction}
            className="btn-violet inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Install
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install banner"
            className="p-1 text-[#948BB0] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showIOSModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowIOSModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-sm surface-panel rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-semibold text-white">{title}</h3>
              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                aria-label="Close"
                className="text-[#A9A0C4] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="list-decimal list-inside space-y-2 text-xs text-[#C4BDD6] leading-relaxed">
              <li>
                Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-violet-300" />{' '}
                <strong className="text-white">Share</strong> button in Safari.
              </li>
              <li>
                Tap <strong className="text-white">Add to Home Screen</strong>.
              </li>
              <li>
                Tap <strong className="text-white">Add</strong> to launch full-screen.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="btn-violet w-full py-2 text-xs font-semibold rounded-lg cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
