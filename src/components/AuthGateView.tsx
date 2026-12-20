import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  generateAccessKey,
  getAccessKeyHint,
  hashAccessKey,
  normalizeAccessKey,
  normalizeSpecialCode,
} from '../lib/accessKey';
import {
  createUserProfile,
  fetchUserProfile,
  recordUserLoginActivity,
  redeemSpecialLoginCode,
} from '../lib/firestoreService';
import { AppLogo } from './AppLogo';
import { PWAInstallButton } from './PWAInstallButton';

const HERO_IMAGE_PATH = '/src/assets/images/hero_academic_desk_1797761009408.jpg';

interface AuthGateViewProps {
  onAuthenticated: (newlyIssuedKey?: string) => void;
}

export function AuthGateView({ onAuthenticated }: AuthGateViewProps) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'special'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [specialCodeInput, setSpecialCodeInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedKey, setIssuedKey] = useState<{ email: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code ?? '';
    switch (code) {
      case 'auth/operation-not-allowed':
        return 'Email/Key sign-in is not yet enabled in the Firebase console. Please enable the Email/Password sign-in provider in Firebase Authentication, or use Continue with Google below.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists. Switch to Sign In and enter your personal access key.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Email or personal access key did not match. Please double-check both and try again.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/too-many-requests':
        return 'Too many sign-in attempts. Please wait a minute and try again.';
      case 'auth/popup-closed-by-user':
        return 'Sign-in window was closed before completing.';
      default:
        return err instanceof Error ? err.message : 'Unable to sign in right now. Please try again.';
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      const existing = await fetchUserProfile(user.uid);
      if (!existing) {
        const personalKey = generateAccessKey();
        const hash = await hashAccessKey(personalKey, user.uid);
        await createUserProfile({
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Student',
          email: user.email || '',
          authMethod: 'google',
          accessKeyEnabled: true,
          accessKeyHint: getAccessKeyHint(personalKey),
          accessKeyHash: hash,
          requireKeyOnOpen: false,
        });
        await recordUserLoginActivity({
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || user.email?.split('@')[0] || 'Student',
          authMethod: 'google',
          bumpProfileCounter: false,
        });
        setIssuedKey({ email: user.email || '', key: personalKey });
        return;
      }
      await recordUserLoginActivity({
        uid: user.uid,
        email: user.email || existing.email,
        displayName: existing.displayName || user.displayName || 'Student',
        authMethod: 'google',
        bumpProfileCounter: true,
      });
      onAuthenticated();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSpecialLoginSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = normalizeSpecialCode(specialCodeInput);
    if (cleaned.length < 6) {
      setError('Enter the special login code issued by the owner (for example EES-XXXX-XXXX-XXXX).');
      return;
    }

    setIsLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      let existing = await fetchUserProfile(user.uid);
      const isNewUser = !existing;
      let issuedPersonalKey: string | null = null;

      if (!existing) {
        issuedPersonalKey = generateAccessKey();
        const hash = await hashAccessKey(issuedPersonalKey, user.uid);
        await createUserProfile({
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'Guest',
          email: user.email || '',
          authMethod: 'special_login',
          accessKeyEnabled: true,
          accessKeyHint: getAccessKeyHint(issuedPersonalKey),
          accessKeyHash: hash,
          requireKeyOnOpen: false,
        });
        existing = await fetchUserProfile(user.uid);
      }

      const redeemed = await redeemSpecialLoginCode({
        rawCode: cleaned,
        uid: user.uid,
        email: user.email || '',
        emailVerified: Boolean(user.emailVerified),
        displayName: existing?.displayName || user.displayName || user.email?.split('@')[0] || 'Guest',
      });

      await recordUserLoginActivity({
        uid: user.uid,
        email: user.email || '',
        displayName: existing?.displayName || user.displayName || 'Guest',
        authMethod: 'special_login',
        specialLoginHint: redeemed.codeHint,
        bumpProfileCounter: !isNewUser,
      });

      if (issuedPersonalKey) {
        setIssuedKey({ email: user.email || '', key: issuedPersonalKey });
        return;
      }
      onAuthenticated();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmailSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    const normalizedKey = normalizeAccessKey(accessKeyInput);

    if (!trimmedEmail || !normalizedKey) {
      setError('Enter both your email address and your personal access key.');
      return;
    }

    setIsLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, normalizedKey);
      const existing = await fetchUserProfile(cred.user.uid);
      await recordUserLoginActivity({
        uid: cred.user.uid,
        email: cred.user.email || trimmedEmail,
        displayName: existing?.displayName || cred.user.displayName || trimmedEmail.split('@')[0],
        authMethod: 'email_key',
        bumpProfileCounter: true,
      });
      onAuthenticated();
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }

    setIsLoading(true);
    try {
      const personalKey = generateAccessKey();
      const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, personalKey);
      const user = cred.user;

      if (trimmedName) {
        await updateProfile(user, { displayName: trimmedName }).catch(() => {});
      }

      const hash = await hashAccessKey(personalKey, user.uid);
      const resolvedName = trimmedName || trimmedEmail.split('@')[0];
      await createUserProfile({
        uid: user.uid,
        displayName: resolvedName,
        email: trimmedEmail,
        authMethod: 'email_key',
        accessKeyEnabled: true,
        accessKeyHint: getAccessKeyHint(personalKey),
        accessKeyHash: hash,
        requireKeyOnOpen: false,
      });
      await recordUserLoginActivity({
        uid: user.uid,
        email: trimmedEmail,
        displayName: resolvedName,
        authMethod: 'email_key',
        bumpProfileCounter: false,
      });

      sendEmailVerification(user).catch(() => {});
      setIssuedKey({ email: trimmedEmail, key: personalKey });
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyKey = async () => {
    if (!issuedKey) return;
    try {
      await navigator.clipboard.writeText(issuedKey.key);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  if (issuedKey) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-lg w-full surface-panel rounded-xl p-8 sm:p-10 space-y-6 section-enter">
          <div className="w-11 h-11 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-emerald-300 mb-1">Account ready</p>
            <h1 className="font-display text-3xl font-semibold text-white">
              Save your personal access key
            </h1>
            <p className="text-sm text-[#C4BDD6] mt-2 leading-relaxed">
              Use this key together with{' '}
              <span className="font-medium text-white">{issuedKey.email}</span> whenever you return
              to EDWARDS ESCALE. For your privacy, we only store a protected hash—so save it
              somewhere safe.
            </p>
          </div>

          <div className="p-4 rounded-lg bg-[#0B0912] border border-violet-400/30 flex items-center justify-between gap-3">
            <code className="font-mono text-lg sm:text-xl font-semibold tracking-wider text-violet-200 select-all">
              {issuedKey.key}
            </code>
            <button
              type="button"
              onClick={handleCopyKey}
              className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer shrink-0"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-300" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copied ? 'Copied' : 'Copy Key'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => onAuthenticated(issuedKey.key)}
            className="btn-violet w-full py-3 px-5 text-sm font-semibold rounded-md cursor-pointer"
          >
            I&apos;ve Saved My Key — Enter EDWARDS ESCALE
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen obsidian-canvas grid grid-cols-1 lg:grid-cols-12 items-stretch">
      {/* Left editorial showcase */}
      <div className="hidden lg:flex lg:col-span-6 relative bg-[#07060C] overflow-hidden border-r border-violet-300/15">
        {!imageFailed ? (
          <img
            src={HERO_IMAGE_PATH}
            alt="Minimalist academic study desk with ruled examination paper"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="w-full h-full object-cover object-center opacity-45 mix-blend-luminosity"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#16112B] via-[#09090E] to-[#1E1038] flex items-center justify-center">
            <FileText className="w-16 h-16 text-violet-500/40" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090E] via-[#1C0F36]/60 to-[#09090E]/55 flex flex-col justify-between p-12 text-white">
          <AppLogo size="md" showName={true} />
          <div className="max-w-lg space-y-4">
            <h1 className="font-display text-4xl xl:text-5xl font-semibold leading-[1.12] display-purple-gradient">
              Master every course from Easy recall to Hard synthesis.
            </h1>
            <p className="text-sm text-[#D6D0E8] leading-relaxed">
              Upload course PDFs, generate structured exams with a built-in AI answer tutor,
              and track every test score across your personal dashboard.
            </p>
          </div>
        </div>
      </div>

      {/* Right auth form */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md surface-panel rounded-2xl p-7 sm:p-9 space-y-7 section-enter">
          <div>
            <div className="lg:hidden mb-5">
              <AppLogo size="sm" showName={true} />
            </div>
            <h2 className="font-display text-3xl font-semibold text-white tracking-tight">
              {mode === 'signin'
                ? 'Sign in to your account'
                : mode === 'special'
                  ? 'Redeem a special login'
                  : 'Create your access key'}
            </h2>
            <p className="text-sm text-[#A9A0C4] mt-1.5 leading-relaxed">
              {mode === 'signin'
                ? 'Log in with Google, or use your email and personal access key.'
                : mode === 'special'
                  ? 'Enter an owner-issued VIP, student, or reviewer pass code and verify with Google.'
                  : 'Enter your email and we will generate a unique personal key for returning sign-ins.'}
            </p>
          </div>

          {/* Segmented Mode Control */}
          <div
            className="grid grid-cols-3 p-1 bg-[#0C0A14] border border-violet-300/15 rounded-lg gap-1"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => {
                setMode('signin');
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                mode === 'signin'
                  ? 'bg-violet-600/30 text-white border border-violet-400/35 shadow-[0_0_16px_rgba(124,58,237,0.3)]'
                  : 'text-[#9F96BA] hover:text-white border border-transparent'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'special'}
              onClick={() => {
                setMode('special');
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                mode === 'special'
                  ? 'bg-fuchsia-600/30 text-white border border-fuchsia-400/40 shadow-[0_0_16px_rgba(192,132,252,0.3)]'
                  : 'text-[#9F96BA] hover:text-white border border-transparent'
              }`}
            >
              Special Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                mode === 'signup'
                  ? 'bg-violet-600/30 text-white border border-violet-400/35 shadow-[0_0_16px_rgba(124,58,237,0.3)]'
                  : 'text-[#9F96BA] hover:text-white border border-transparent'
              }`}
            >
              New Key
            </button>
          </div>

          {/* Google Sign-In */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isLoading}
            className="btn-ghost-dark w-full py-2.5 px-4 rounded-md text-sm font-medium flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="relative flex items-center">
            <div className="flex-1 border-t border-violet-300/15" />
            <span className="px-3 text-xs text-[#948BB0]">or with email &amp; personal key</span>
            <div className="flex-1 border-t border-violet-300/15" />
          </div>

          {mode === 'special' ? (
            <form onSubmit={handleSpecialLoginSignIn} className="space-y-4">
              <div className="p-3.5 rounded-lg bg-fuchsia-500/10 border border-fuchsia-400/25 text-xs text-fuchsia-100/90 leading-relaxed">
                Paste the special login code given to you by the EDWARDS ESCALE owner. You&apos;ll verify your identity with Google to activate your pass.
              </div>

              <div>
                <label htmlFor="special-code" className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                  Special login code
                </label>
                <input
                  id="special-code"
                  type="text"
                  required
                  maxLength={36}
                  value={specialCodeInput}
                  onChange={(e) => setSpecialCodeInput(e.target.value.toUpperCase())}
                  placeholder="EES-XXXX-XXXX-XXXX"
                  className="input-obsidian w-full px-3.5 py-2.5 text-sm font-mono tracking-wider rounded-md placeholder:font-sans placeholder:tracking-normal"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="btn-violet w-full py-2.5 px-4 text-sm font-semibold rounded-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                Verify Pass &amp; Sign In with Google
              </button>
            </form>
          ) : mode === 'signin' ? (
            <form onSubmit={handleEmailSignIn} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  className="input-obsidian w-full px-3.5 py-2.5 text-sm rounded-md"
                />
              </div>

              <div>
                <label htmlFor="auth-key" className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                  Personal access key
                </label>
                <input
                  id="auth-key"
                  type="password"
                  required
                  value={accessKeyInput}
                  onChange={(e) => setAccessKeyInput(e.target.value)}
                  placeholder="EE-XXXX-XXXX-XXXX"
                  className="input-obsidian w-full px-3.5 py-2.5 text-sm font-mono rounded-md placeholder:font-sans"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="btn-violet w-full py-2.5 px-4 text-sm font-semibold rounded-md flex items-center justify-center gap-2 cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                Sign In with Access Key
              </button>
            </form>
          ) : (
            <form onSubmit={handleCreateAccount} className="space-y-4">
              <div>
                <label htmlFor="signup-name" className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                  Full name
                </label>
                <input
                  id="signup-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  maxLength={80}
                  className="input-obsidian w-full px-3.5 py-2.5 text-sm rounded-md"
                />
              </div>

              <div>
                <label htmlFor="signup-email" className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                  Email address
                </label>
                <input
                  id="signup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  className="input-obsidian w-full px-3.5 py-2.5 text-sm rounded-md"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="btn-violet w-full py-2.5 px-4 text-sm font-semibold rounded-md flex items-center justify-center gap-2 cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                Generate My Personal Key
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-violet-300/12 flex flex-col gap-2">
            <PWAInstallButton variant="student" fullWidth={true} />
          </div>
        </div>
      </div>
    </div>
  );
}
