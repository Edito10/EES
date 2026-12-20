import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'admin' | 'student';
  fullWidth?: boolean;
  compact?: boolean;
}

export function PWAInstallButton({
  variant = 'student',
  fullWidth = false,
  compact = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Suppress button when already launched as an installed standalone app
  if (isInstalled) {
    return null;
  }

  const isAdmin = variant === 'admin';
  const appName = isAdmin ? 'EDWARDS ESCALE Admin' : 'EDWARDS ESCALE';
  const shortLabel = isAdmin ? 'Install Admin' : 'Install App';
  const fullLabel = isAdmin ? 'Install Admin App' : 'Install Student App';
  const iconSrc = isAdmin ? '/icons/admin-192x192.png' : '/icons/student-192x192.png';
  const appUrl =
    typeof window !== 'undefined'
      ? isAdmin
        ? `${window.location.origin}/`
        : `${window.location.origin}/student/`
      : isAdmin
        ? '/'
        : '/student/';

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore
    }
  };

  const btnStyle = isAdmin
    ? 'border border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22 hover:text-white'
    : 'border border-violet-400/35 bg-violet-500/15 text-violet-100 hover:bg-violet-500/28 hover:text-white';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        } ${fullWidth ? 'w-full' : ''} ${btnStyle}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? shortLabel : fullLabel}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div
            className="w-full max-w-md surface-panel rounded-2xl p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={iconSrc}
                  alt={appName}
                  className="w-12 h-12 rounded-xl border border-white/15 shrink-0"
                />
                <div>
                  <h3 id="pwa-install-title" className="font-display text-lg font-semibold text-white">
                    Install {appName}
                  </h3>
                  <p className="text-xs text-[#A9A0C4]">
                    Runs full-screen like a native app with offline shell support.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="text-[#A9A0C4] hover:text-white p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-3 rounded-xl bg-[#0D0A17] border border-violet-300/15 p-4 text-sm text-[#D6D0E8]">
                <p className="flex items-center gap-2 font-medium text-white">
                  <Smartphone className="w-4 h-4 text-violet-300" />
                  Install on iPhone / iPad (Safari)
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-[#C4BDD6]">
                  <li>
                    Open this app directly in Safari using the link below.
                  </li>
                  <li>
                    Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-violet-300" />{' '}
                    <strong className="text-white">Share</strong> button in the browser bar.
                  </li>
                  <li>
                    Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl bg-[#0D0A17] border border-violet-300/15 p-4 text-sm text-[#D6D0E8]">
                <p className="font-medium text-white text-sm">
                  {isInIframe
                    ? 'Open outside the preview frame to install'
                    : 'Install from your browser menu'}
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-[#C4BDD6]">
                  {isInIframe && (
                    <li>Click <strong className="text-white">Open in New Tab</strong> below so your browser can show the install prompt.</li>
                  )}
                  <li>
                    <strong className="text-white">Chrome / Edge (Desktop):</strong> Click the install icon on the right side of the address bar, or open menu → <em>Install {appName}</em>.
                  </li>
                  <li>
                    <strong className="text-white">Android (Chrome):</strong> Tap the three-dot menu → <em>Install app</em> / <em>Add to Home screen</em>.
                  </li>
                </ol>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={appUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-violet flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in New Tab
              </a>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="btn-ghost-dark inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg cursor-pointer"
              >
                {copiedUrl ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedUrl ? 'Copied' : 'Copy Link'}
              </button>
            </div>
            <a
              href={
                isAdmin
                  ? '/downloads/EDWARDS-ESCALE-Admin-Desktop.zip'
                  : '/downloads/EDWARDS-ESCALE-Student-Desktop.zip'
              }
              download={
                isAdmin
                  ? 'EDWARDS-ESCALE-Admin-Desktop.zip'
                  : 'EDWARDS-ESCALE-Student-Desktop.zip'
              }
              className="btn-ghost-dark w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              Download Electron Desktop App (.zip)
            </a>
          </div>
        </div>
      )}
    </>
  );
}
