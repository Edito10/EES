export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type Listener = () => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let isInstalled = false;
let initialized = false;
const listeners = new Set<Listener>();

function notify() {
  listeners.forEach((fn) => fn());
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/**
 * Attach beforeinstallprompt / appinstalled listeners as early as possible
 * (before React mounts auth gates or loading spinners) so the browser's
 * install event is never missed.
 */
export function initPWAStore(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;
  isInstalled = checkStandalone();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    isInstalled = true;
    deferredPrompt = null;
    notify();
  });

  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        isInstalled = true;
        deferredPrompt = null;
        notify();
      }
    };
    mq.addEventListener?.('change', onChange);
  } catch {
    // ignore
  }
}

export function getPWAState() {
  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS:
      typeof window !== 'undefined' &&
      /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase()),
  };
}

export function subscribePWAState(listener: Listener): () => void {
  initPWAStore();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function triggerPWAInstall(): Promise<boolean> {
  if (!deferredPrompt) return false;
  const promptEvent = deferredPrompt;
  await promptEvent.prompt();
  const { outcome } = await promptEvent.userChoice;
  if (outcome === 'accepted') {
    isInstalled = true;
    deferredPrompt = null;
    notify();
    return true;
  }
  deferredPrompt = null;
  notify();
  return false;
}

// Auto-initialize on module import
initPWAStore();
