import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Loader2, LogOut, ShieldAlert } from 'lucide-react';
import { AdminAuthGateView } from './components/AdminAuthGateView';
import { AdminShell } from './components/AdminShell';
import { AdminAppView } from './components/AdminAppView';
import { AccessKeyLockScreen } from './components/AccessKeyLockScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppLogo } from './components/AppLogo';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { auth } from './lib/firebase';
import { PRIMARY_OWNER_EMAIL } from './lib/accessKey';
import {
  checkIsAdminUser,
  fetchAllAdmins,
  fetchAllAttemptsForOwner,
  fetchAllExamsForOwner,
  fetchAllLoginEventsForOwner,
  fetchAllSpecialLogins,
  fetchAllUsersForOwner,
  fetchUserProfile,
  recordUserLoginActivity,
} from './lib/firestoreService';
import type {
  AdminRoleRecord,
  AdminView,
  GeneratedExam,
  LoginEventRecord,
  SpecialLoginRecord,
  TestAttemptRecord,
  UserProfile,
} from './types/exam';

const UNLOCK_SESSION_KEY = 'edwards_escale_admin_unlocked_uid';

function formatRelativeTime(iso: string | null): string | null {
  if (!iso) return null;
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function readInitialAdminView(): AdminView {
  if (typeof window === 'undefined') return 'overview';
  const v = new URLSearchParams(window.location.search).get('view');
  if (v === 'users' || v === 'special' || v === 'logins' || v === 'content' || v === 'database') {
    return v;
  }
  return 'overview';
}

function StandaloneAdminApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [adminCheckDone, setAdminCheckDone] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [ownerProfile, setOwnerProfile] = useState<UserProfile | null>(null);
  const [isUnlocked, setIsUnlocked] = useState(true);

  const [activeView, setActiveView] = useState<AdminView>(readInitialAdminView);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [admins, setAdmins] = useState<AdminRoleRecord[]>([]);
  const [specialLogins, setSpecialLogins] = useState<SpecialLoginRecord[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginEventRecord[]>([]);
  const [exams, setExams] = useState<GeneratedExam[]>([]);
  const [attempts, setAttempts] = useState<TestAttemptRecord[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const loadAllAdminData = useCallback(async () => {
    setIsLoadingData(true);
    setLoadError(null);
    try {
      const [
        loadedUsers,
        loadedAdmins,
        loadedSpecial,
        loadedEvents,
        loadedExams,
        loadedAttempts,
      ] = await Promise.all([
        fetchAllUsersForOwner(),
        fetchAllAdmins(),
        fetchAllSpecialLogins(),
        fetchAllLoginEventsForOwner(),
        fetchAllExamsForOwner(),
        fetchAllAttemptsForOwner(),
      ]);
      setUsers(loadedUsers);
      setAdmins(loadedAdmins);
      setSpecialLogins(loadedSpecial);
      setLoginEvents(loadedEvents);
      setExams(loadedExams);
      setAttempts(loadedAttempts);
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      console.error('Admin data load error:', err);
      setLoadError(
        'Could not load records from Firebase Firestore. Verify your account has admin permissions and that your connection is active.',
      );
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setAdminCheckDone(false);
        setIsAdmin(false);
        setOwnerProfile(null);
        setIsUnlocked(true);
        setUsers([]);
        setAdmins([]);
        setSpecialLogins([]);
        setLoginEvents([]);
        setExams([]);
        setAttempts([]);
        setLoadError(null);
        setLastSyncedAt(null);
        setActiveView('overview');
        try {
          sessionStorage.removeItem(UNLOCK_SESSION_KEY);
        } catch {
          // ignore
        }
      }
    });
    return unsubscribe;
  }, []);

  // Verify admin authorization before querying any database collections
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    const verifyAndLoad = async () => {
      setAdminCheckDone(false);
      const allowed = await checkIsAdminUser({
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
      });
      if (cancelled) return;
      setIsAdmin(allowed);
      setAdminCheckDone(true);

      if (!allowed) return;

      const profile = await fetchUserProfile(user.uid).catch(() => null);
      if (cancelled) return;
      setOwnerProfile(profile);

      if (profile?.requireKeyOnOpen && profile.accessKeyHash) {
        let unlockedUid: string | null = null;
        try {
          unlockedUid = sessionStorage.getItem(UNLOCK_SESSION_KEY);
        } catch {
          // ignore
        }
        setIsUnlocked(unlockedUid === user.uid);
      } else {
        setIsUnlocked(true);
      }

      // Log verified admin sign-in event (non-blocking)
      void recordUserLoginActivity({
        uid: user.uid,
        email: user.email || '',
        displayName: profile?.displayName || user.displayName || 'Admin',
        authMethod: user.providerData.some((p) => p.providerId === 'google.com')
          ? 'google'
          : 'email_key',
        bumpProfileCounter: Boolean(profile),
      });

      await loadAllAdminData();
    };

    verifyAndLoad();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, loadAllAdminData]);

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      showToast('Signed out.');
    } catch {
      showToast('Could not sign out right now.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#C4BDD6]">
          <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
          Starting EDWARDS ESCALE Admin…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AdminAuthGateView
        onSignedIn={() => {
          try {
            if (auth.currentUser) {
              sessionStorage.setItem(UNLOCK_SESSION_KEY, auth.currentUser.uid);
            }
          } catch {
            // ignore
          }
          setIsUnlocked(true);
        }}
      />
    );
  }

  if (!adminCheckDone) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#C4BDD6]">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
          Verifying admin access…
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full surface-panel rounded-2xl p-8 text-center space-y-5">
          <div className="flex justify-center">
            <AppLogo size="sm" showName={true} />
          </div>
          <div className="w-12 h-12 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-300 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-semibold text-white">
              Admin Access Restricted
            </h1>
            <p className="text-sm text-[#C4BDD6] leading-relaxed">
              This standalone app is restricted to the EDWARDS ESCALE owner (
              <span className="font-mono text-xs text-violet-200">{PRIMARY_OWNER_EMAIL}</span>
              ) and appointed co-admins. You are currently signed in as{' '}
              <span className="font-medium text-white">{user.email}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="btn-violet inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 text-sm font-semibold rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out &amp; Switch Account
          </button>
        </div>
      </div>
    );
  }

  if (ownerProfile?.requireKeyOnOpen && ownerProfile.accessKeyHash && !isUnlocked) {
    return (
      <AccessKeyLockScreen
        email={ownerProfile.email || user.email || ''}
        expectedHash={ownerProfile.accessKeyHash}
        uid={user.uid}
        hint={ownerProfile.accessKeyHint}
        onUnlock={() => {
          try {
            sessionStorage.setItem(UNLOCK_SESSION_KEY, user.uid);
          } catch {
            // ignore
          }
          setIsUnlocked(true);
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <>
      <AdminShell
        activeView={activeView}
        onNavigate={(view) => {
          setActiveView(view);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        ownerEmail={user.email || ownerProfile?.email || PRIMARY_OWNER_EMAIL}
        counts={{
          users: users.length,
          special: specialLogins.length,
          logins: loginEvents.length,
          exams: exams.length,
        }}
        isRefreshing={isLoadingData}
        lastSyncedLabel={formatRelativeTime(lastSyncedAt)}
        onRefresh={loadAllAdminData}
        onSignOut={handleSignOut}
      >
        <AdminAppView
          activeView={activeView}
          onNavigate={(view) => {
            setActiveView(view);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          currentUserUid={user.uid}
          users={users}
          setUsers={setUsers}
          admins={admins}
          setAdmins={setAdmins}
          specialLogins={specialLogins}
          setSpecialLogins={setSpecialLogins}
          loginEvents={loginEvents}
          exams={exams}
          setExams={setExams}
          attempts={attempts}
          setAttempts={setAttempts}
          isLoading={isLoadingData}
          loadError={loadError}
          onToast={showToast}
        />
      </AdminShell>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-[#1A1530] border border-violet-400/35 text-violet-100 text-xs font-medium shadow-[0_12px_30px_rgba(124,58,237,0.35)]"
        >
          {toast}
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StandaloneAdminApp />
      <PWAInstallBanner variant="admin" />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
