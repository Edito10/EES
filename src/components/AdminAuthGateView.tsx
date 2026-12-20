import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Database,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { normalizeAccessKey, PRIMARY_OWNER_EMAIL } from '../lib/accessKey';
import { AppLogo } from './AppLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface AdminAuthGateViewProps {
  onSignedIn: () => void;
}

export function AdminAuthGateView({ onSignedIn }: AdminAuthGateViewProps) {
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [email, setEmail] = useState('');
  const [accessKey, setAccessKey] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mapError = (err: unknown): string => {
    const code = (err as { code?: string })?.code ?? '';
    switch (code) {
      case 'auth/popup-closed-by-user':
        return 'Sign-in window was closed before completing.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Email or access key did not match.';
      case 'auth/operation-not-allowed':
        return 'Email/Key sign-in is not enabled in Firebase Authentication. Use Google Sign-In instead.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a minute and try again.';
      default:
        return err instanceof Error ? err.message : 'Unable to sign in right now.';
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onSignedIn();
    } catch (err) {
      setError(mapError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmailKeySignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    const cleanedKey = normalizeAccessKey(accessKey);
    if (!trimmedEmail || !cleanedKey) {
      setError('Enter both your email address and access key.');
      return;
    }
    setIsLoading(true);
    try {
      await signInWithEmailAndPassword(auth, trimmedEmail, cleanedKey);
      onSignedIn();
    } catch (err) {
      setError(mapError(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen obsidian-canvas grid grid-cols-1 lg:grid-cols-12 items-stretch">
      {/* Left Admin Command Visual Panel */}
      <div className="hidden lg:flex lg:col-span-6 relative bg-[#07050C] border-r border-violet-300/15 overflow-hidden p-12 flex-col justify-between">
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 20% 25%, rgba(124, 58, 237, 0.25), transparent 50%), radial-gradient(circle at 80% 80%, rgba(16, 185, 129, 0.14), transparent 45%)',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3">
          <AppLogo size="md" showName={true} />
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold uppercase tracking-widest bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
            Admin App
          </span>
        </div>

        <div className="relative z-10 max-w-lg space-y-6">
          <h1 className="font-display text-4xl xl:text-5xl font-semibold leading-[1.12] display-purple-gradient">
            Private control center for EDWARDS ESCALE.
          </h1>
          <p className="text-sm text-[#C4BDD6] leading-relaxed">
            A dedicated owner console separated from the student app, connected live to the same Firebase Firestore database.
          </p>

          <div className="grid grid-cols-1 gap-3 pt-2">
            {[
              {
                icon: Users,
                title: 'Know every user & sign-in',
                desc: 'Monitor active accounts, exams created, scores, and full login activity.',
              },
              {
                icon: KeyRound,
                title: 'Issue special login passes',
                desc: 'Create VIP, Student, or Reviewer codes with email lock, usage caps, and expiry.',
              },
              {
                icon: Database,
                title: 'Direct Firebase connection',
                desc: 'Manage co-admins, suspend accounts, moderate exams, and export CSV reports.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="p-4 rounded-xl bg-[#110D1E]/85 border border-violet-300/15 flex items-start gap-3.5"
                >
                  <div className="w-9 h-9 rounded-lg bg-violet-600/20 border border-violet-400/30 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-violet-300" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    <p className="text-xs text-[#A9A0C4] mt-0.5">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <p className="relative z-10 text-xs font-mono text-[#887EA6]">
          Restricted to verified owner ({PRIMARY_OWNER_EMAIL}) &amp; appointed co-admins
        </p>
      </div>

      {/* Right Sign-In Card */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md surface-panel rounded-2xl p-7 sm:p-9 space-y-6 section-enter">
          <div className="lg:hidden flex items-center gap-2.5">
            <AppLogo size="sm" showName={true} />
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
              Admin
            </span>
          </div>

          <div className="space-y-2">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h2 className="font-display text-3xl font-semibold text-white tracking-tight pt-1">
              Owner &amp; Admin Sign-In
            </h2>
            <p className="text-sm text-[#A9A0C4] leading-relaxed">
              Sign in with your authorized owner Google account to open the private management dashboard.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isLoading}
            className="btn-violet w-full py-3 px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  fillOpacity="0.95"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#FFFFFF"
                  fillOpacity="0.82"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FFFFFF"
                  fillOpacity="0.7"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                />
                <path
                  fill="#FFFFFF"
                  fillOpacity="0.88"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            Continue with Google
          </button>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                setShowKeyForm((v) => !v);
                setError(null);
              }}
              className="text-xs text-[#A9A0C4] hover:text-violet-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              {showKeyForm ? 'Hide co-admin email & key login' : 'Co-admin email & access key sign-in'}
            </button>
          </div>

          {showKeyForm && (
            <form onSubmit={handleEmailKeySignIn} className="space-y-3.5 pt-2 border-t border-violet-300/15">
              <div>
                <label htmlFor="admin-email" className="block text-xs font-medium text-[#C4BDD6] mb-1">
                  Admin email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@domain.com"
                  className="input-obsidian w-full px-3.5 py-2 text-sm rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="admin-key" className="block text-xs font-medium text-[#C4BDD6] mb-1">
                  Personal access key
                </label>
                <input
                  id="admin-key"
                  type="password"
                  required
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                  placeholder="EE-XXXX-XXXX-XXXX"
                  className="input-obsidian w-full px-3.5 py-2 text-sm font-mono rounded-lg placeholder:font-sans"
                />
              </div>
              <button
                type="submit"
                disabled={isLoading}
                className="btn-ghost-dark w-full py-2.5 px-4 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Sign In with Access Key
              </button>
            </form>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3 border-t border-violet-300/12 pt-4">
            <PWAInstallButton variant="admin" fullWidth={true} />
            <a
              href="/student/"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost-dark w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open &amp; Install Student App
            </a>
            <p className="text-[11px] text-[#887EA6] leading-relaxed">
              Public sign-ups and student exams live in the separate EDWARDS ESCALE student app. Unauthorized accounts cannot access records here.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
