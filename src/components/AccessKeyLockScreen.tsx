import { useState, type FormEvent } from 'react';
import { AlertCircle, KeyRound, Loader2, LogOut } from 'lucide-react';
import { hashAccessKey } from '../lib/accessKey';
import { AppLogo } from './AppLogo';

interface AccessKeyLockScreenProps {
  email: string;
  expectedHash: string;
  uid: string;
  hint: string;
  onUnlock: () => void;
  onSignOut: () => void;
}

export function AccessKeyLockScreen({
  email,
  expectedHash,
  uid,
  hint,
  onUnlock,
  onSignOut,
}: AccessKeyLockScreenProps) {
  const [keyInput, setKeyInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!keyInput.trim()) {
      setError('Enter your personal access key to continue.');
      return;
    }
    setChecking(true);
    try {
      const candidateHash = await hashAccessKey(keyInput, uid);
      if (candidateHash === expectedHash) {
        onUnlock();
      } else {
        setError('That access key did not match this account. Please try again.');
      }
    } catch {
      setError('Unable to verify key in this browser.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen obsidian-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-md surface-panel rounded-2xl p-8 space-y-6 section-enter">
        <div className="flex items-center justify-between">
          <AppLogo size="md" showName={true} />
          <div className="w-10 h-10 rounded-lg bg-violet-500/20 border border-violet-400/35 text-violet-300 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
        </div>
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">
            Enter your access key
          </h1>
          <p className="text-xs text-[#A9A0C4] mt-1.5">
            Signed in as <span className="font-medium text-white">{email}</span>
            {hint ? ` · Hint: ${hint}` : ''}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="EE-XXXX-XXXX-XXXX"
            autoFocus
            className="input-obsidian w-full px-3.5 py-2.5 text-sm font-mono rounded-md placeholder:font-sans"
          />

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={checking}
            className="btn-violet w-full py-2.5 px-4 text-sm font-semibold rounded-md flex items-center justify-center gap-2 cursor-pointer"
          >
            {checking && <Loader2 className="w-4 h-4 animate-spin" />}
            Unlock Workspace
          </button>
        </form>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-[#948BB0] hover:text-white cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out and switch account
        </button>
      </div>
    </div>
  );
}
