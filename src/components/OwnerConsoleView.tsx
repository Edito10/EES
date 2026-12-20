import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Ban,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  escapeCsvCell,
  generateSpecialLoginCode,
  PRIMARY_OWNER_EMAIL,
} from '../lib/accessKey';
import {
  createSpecialLoginPass,
  deleteSpecialLoginPass,
  deleteUserProfileByOwner,
  fetchAllAdmins,
  fetchAllAttemptsForOwner,
  fetchAllExamsForOwner,
  fetchAllLoginEventsForOwner,
  fetchAllSpecialLogins,
  fetchAllUsersForOwner,
  fetchRedemptionsForSpecialLogin,
  grantCoAdminRole,
  revokeCoAdminRole,
  updateSpecialLoginStatus,
  updateUserByOwner,
} from '../lib/firestoreService';
import type {
  AccountTier,
  AdminRoleRecord,
  GeneratedExam,
  LoginEventRecord,
  SpecialLoginRecord,
  SpecialLoginRedemptionRecord,
  SpecialLoginRole,
  TestAttemptRecord,
  UserProfile,
} from '../types/exam';

type OwnerTab = 'users' | 'special' | 'logins' | 'database';
type UserFilter = 'all' | 'active' | 'suspended' | 'special' | 'google' | 'email_key' | 'admins';
type LoginMethodFilter = 'all' | 'google' | 'email_key' | 'special_login';

interface OwnerConsoleViewProps {
  currentUserUid: string;
  currentUserEmail: string;
  onToast: (message: string) => void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRelative(iso?: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function authMethodLabel(method: UserProfile['authMethod']): string {
  switch (method) {
    case 'google':
      return 'Google';
    case 'email_key':
      return 'Email + Key';
    case 'special_login':
      return 'Special Login';
  }
}

function tierBadgeClass(tier?: AccountTier): string {
  switch (tier) {
    case 'vip':
      return 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-400/35';
    case 'reviewer':
      return 'bg-amber-500/15 text-amber-200 border-amber-400/35';
    case 'student':
      return 'bg-violet-500/15 text-violet-200 border-violet-400/35';
    default:
      return 'bg-white/5 text-[#C4BDD6] border-white/15';
  }
}

export function OwnerConsoleView({
  currentUserUid,
  currentUserEmail,
  onToast,
}: OwnerConsoleViewProps) {
  const [activeTab, setActiveTab] = useState<OwnerTab>('users');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [admins, setAdmins] = useState<AdminRoleRecord[]>([]);
  const [specialLogins, setSpecialLogins] = useState<SpecialLoginRecord[]>([]);
  const [loginEvents, setLoginEvents] = useState<LoginEventRecord[]>([]);
  const [exams, setExams] = useState<GeneratedExam[]>([]);
  const [attempts, setAttempts] = useState<TestAttemptRecord[]>([]);

  // Users tab state
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [selectedUserUid, setSelectedUserUid] = useState<string | null>(null);
  const [mutatingUid, setMutatingUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);

  // Special logins tab state
  const [showCreatePass, setShowCreatePass] = useState(true);
  const [passLabel, setPassLabel] = useState('');
  const [passCode, setPassCode] = useState(() => generateSpecialLoginCode('EES'));
  const [passEmail, setPassEmail] = useState('');
  const [passRole, setPassRole] = useState<SpecialLoginRole>('vip');
  const [passMaxUses, setPassMaxUses] = useState(1);
  const [passExpires, setPassExpires] = useState('');
  const [passNotes, setPassNotes] = useState('');
  const [isCreatingPass, setIsCreatingPass] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);
  const [revealedPass, setRevealedPass] = useState<{
    label: string;
    code: string;
    email: string;
    role: SpecialLoginRole;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeletePassHash, setConfirmDeletePassHash] = useState<string | null>(null);
  const [viewingRedemptionsFor, setViewingRedemptionsFor] = useState<SpecialLoginRecord | null>(null);
  const [redemptions, setRedemptions] = useState<SpecialLoginRedemptionRecord[]>([]);
  const [loadingRedemptions, setLoadingRedemptions] = useState(false);

  // Login activity tab state
  const [loginSearch, setLoginSearch] = useState('');
  const [loginFilter, setLoginFilter] = useState<LoginMethodFilter>('all');

  const loadAll = useCallback(async () => {
    setIsLoading(true);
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
      console.error('Owner console load error:', err);
      setLoadError(
        'Could not load owner records from Firebase. Make sure you are signed in with your verified owner account.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const adminUidSet = useMemo(() => new Set(admins.map((a) => a.uid)), [admins]);

  const examsByUser = useMemo(() => {
    const map = new Map<string, GeneratedExam[]>();
    for (const exam of exams) {
      if (!exam.ownerId) continue;
      const list = map.get(exam.ownerId) ?? [];
      list.push(exam);
      map.set(exam.ownerId, list);
    }
    return map;
  }, [exams]);

  const attemptsByUser = useMemo(() => {
    const map = new Map<string, TestAttemptRecord[]>();
    for (const attempt of attempts) {
      const list = map.get(attempt.ownerId) ?? [];
      list.push(attempt);
      map.set(attempt.ownerId, list);
    }
    return map;
  }, [attempts]);

  const eventsByUser = useMemo(() => {
    const map = new Map<string, LoginEventRecord[]>();
    for (const ev of loginEvents) {
      const list = map.get(ev.uid) ?? [];
      list.push(ev);
      map.set(ev.uid, list);
    }
    return map;
  }, [loginEvents]);

  const kpis = useMemo(() => {
    const totalUsers = users.length;
    const suspendedUsers = users.filter((u) => u.status === 'suspended').length;
    const activeSpecialPasses = specialLogins.filter((p) => p.status === 'active').length;
    const totalRedemptions = specialLogins.reduce((sum, p) => sum + p.usedCount, 0);
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const recentLogins24h = loginEvents.filter((e) => new Date(e.createdAt).getTime() >= dayAgo).length;
    const avgScore =
      attempts.length > 0
        ? Math.round(attempts.reduce((s, a) => s + a.percentage, 0) / attempts.length)
        : 0;
    return {
      totalUsers,
      suspendedUsers,
      activeSpecialPasses,
      totalRedemptions,
      recentLogins24h,
      totalLogins: loginEvents.length,
      totalExams: exams.length,
      totalAttempts: attempts.length,
      avgScore,
    };
  }, [users, specialLogins, loginEvents, exams, attempts]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userFilter === 'active' && u.status === 'suspended') return false;
      if (userFilter === 'suspended' && u.status !== 'suspended') return false;
      if (
        userFilter === 'special' &&
        u.authMethod !== 'special_login' &&
        (!u.accountTier || u.accountTier === 'standard') &&
        !u.specialLoginLabel
      ) {
        return false;
      }
      if (userFilter === 'google' && u.authMethod !== 'google') return false;
      if (userFilter === 'email_key' && u.authMethod !== 'email_key') return false;
      if (
        userFilter === 'admins' &&
        !adminUidSet.has(u.uid) &&
        u.email.toLowerCase() !== PRIMARY_OWNER_EMAIL.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        (u.specialLoginLabel || '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userFilter, adminUidSet]);

  const filteredEvents = useMemo(() => {
    const q = loginSearch.trim().toLowerCase();
    return loginEvents.filter((ev) => {
      if (loginFilter !== 'all' && ev.authMethod !== loginFilter) return false;
      if (!q) return true;
      return (
        ev.displayName.toLowerCase().includes(q) ||
        ev.email.toLowerCase().includes(q) ||
        ev.deviceSummary.toLowerCase().includes(q) ||
        ev.specialLoginHint.toLowerCase().includes(q)
      );
    });
  }, [loginEvents, loginSearch, loginFilter]);

  const selectedUser = useMemo(
    () => users.find((u) => u.uid === selectedUserUid) ?? null,
    [users, selectedUserUid],
  );

  const handleCopy = async (text: string, id: string, toastMsg = 'Copied to clipboard.') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
      onToast(toastMsg);
    } catch {
      onToast('Could not copy automatically. Please select and copy the text.');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'UID',
      'Display Name',
      'Email',
      'Status',
      'Account Tier',
      'Auth Method',
      'Special Pass Label',
      'Login Count',
      'Exams Created',
      'Attempts',
      'Last Login',
      'Joined At',
    ];
    const rows = users.map((u) => {
      const userExams = examsByUser.get(u.uid)?.length ?? 0;
      const userAttempts = attemptsByUser.get(u.uid)?.length ?? 0;
      return [
        u.uid,
        u.displayName,
        u.email,
        u.status || 'active',
        u.accountTier || 'standard',
        u.authMethod,
        u.specialLoginLabel || '',
        u.loginCount ?? 0,
        userExams,
        userAttempts,
        u.lastLoginAt || '',
        u.createdAt,
      ]
        .map(escapeCsvCell)
        .join(',');
    });
    const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `edwards-escale-users-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast(`Exported ${users.length} user records to CSV.`);
  };

  const handleToggleSuspend = async (target: UserProfile) => {
    if (target.email.toLowerCase() === PRIMARY_OWNER_EMAIL.toLowerCase()) {
      onToast('The primary owner account cannot be suspended.');
      return;
    }
    const nextStatus = target.status === 'suspended' ? 'active' : 'suspended';
    setMutatingUid(target.uid);
    try {
      await updateUserByOwner({
        uid: target.uid,
        status: nextStatus,
        accountTier: target.accountTier || 'standard',
        specialLoginHash: target.specialLoginHash || '',
        specialLoginLabel: target.specialLoginLabel || '',
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, status: nextStatus } : u)),
      );
      onToast(
        nextStatus === 'suspended'
          ? `Suspended access for ${target.email}.`
          : `Reactivated ${target.email}.`,
      );
    } catch (err) {
      console.error('Status update failed:', err);
      onToast('Could not update user status.');
    } finally {
      setMutatingUid(null);
    }
  };

  const handleChangeTier = async (target: UserProfile, nextTier: AccountTier) => {
    setMutatingUid(target.uid);
    try {
      await updateUserByOwner({
        uid: target.uid,
        status: target.status || 'active',
        accountTier: nextTier,
        specialLoginHash: target.specialLoginHash || '',
        specialLoginLabel: target.specialLoginLabel || '',
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, accountTier: nextTier } : u)),
      );
      onToast(`Updated ${target.displayName || target.email} to ${nextTier.toUpperCase()}.`);
    } catch (err) {
      console.error('Tier update failed:', err);
      onToast('Could not update user tier.');
    } finally {
      setMutatingUid(null);
    }
  };

  const handleToggleCoAdmin = async (target: UserProfile) => {
    if (target.email.toLowerCase() === PRIMARY_OWNER_EMAIL.toLowerCase()) {
      onToast('The primary owner already holds permanent admin access.');
      return;
    }
    setMutatingUid(target.uid);
    try {
      if (adminUidSet.has(target.uid)) {
        await revokeCoAdminRole(target.uid);
        setAdmins((prev) => prev.filter((a) => a.uid !== target.uid));
        onToast(`Revoked co-admin role for ${target.email}.`);
      } else {
        await grantCoAdminRole({
          targetUid: target.uid,
          targetEmail: target.email,
          targetDisplayName: target.displayName,
          grantedByUid: currentUserUid,
        });
        setAdmins((prev) => [
          ...prev,
          {
            uid: target.uid,
            email: target.email,
            displayName: target.displayName,
            grantedByUid: currentUserUid,
            createdAt: new Date().toISOString(),
          },
        ]);
        onToast(`Granted co-admin access to ${target.email}.`);
      }
    } catch (err) {
      console.error('Co-admin toggle failed:', err);
      onToast('Could not update co-admin permission.');
    } finally {
      setMutatingUid(null);
    }
  };

  const handleDeleteUser = async (target: UserProfile) => {
    if (target.email.toLowerCase() === PRIMARY_OWNER_EMAIL.toLowerCase()) {
      onToast('Cannot remove the primary owner profile.');
      return;
    }
    setMutatingUid(target.uid);
    try {
      await deleteUserProfileByOwner(target.uid);
      setUsers((prev) => prev.filter((u) => u.uid !== target.uid));
      setSelectedUserUid(null);
      setConfirmDeleteUid(null);
      onToast(`Removed user profile for ${target.email}.`);
    } catch (err) {
      console.error('User delete failed:', err);
      onToast('Could not delete user profile.');
    } finally {
      setMutatingUid(null);
    }
  };

  const handleCreateSpecialLogin = async (e: FormEvent) => {
    e.preventDefault();
    setPassError(null);
    if (!passLabel.trim()) {
      setPassError('Enter a clear label so you remember who this special login is for.');
      return;
    }
    setIsCreatingPass(true);
    try {
      const expiresAtIso = passExpires ? new Date(`${passExpires}T23:59:59`).toISOString() : undefined;
      const created = await createSpecialLoginPass({
        rawCode: passCode,
        label: passLabel,
        assignedEmail: passEmail,
        roleGranted: passRole,
        maxUses: passMaxUses,
        expiresAtIso,
        notes: passNotes,
        createdByUid: currentUserUid,
      });
      setSpecialLogins((prev) => [created, ...prev]);
      setRevealedPass({
        label: created.label,
        code: passCode.trim().toUpperCase(),
        email: created.assignedEmail,
        role: created.roleGranted,
      });
      setPassLabel('');
      setPassEmail('');
      setPassNotes('');
      setPassExpires('');
      setPassMaxUses(1);
      setPassCode(generateSpecialLoginCode('EES'));
      onToast('Special login pass saved to Firebase.');
    } catch (err) {
      setPassError(err instanceof Error ? err.message : 'Could not create special login pass.');
    } finally {
      setIsCreatingPass(false);
    }
  };

  const handleToggleSpecialStatus = async (pass: SpecialLoginRecord) => {
    const nextStatus = pass.status === 'active' ? 'revoked' : 'active';
    try {
      await updateSpecialLoginStatus(pass.codeHash, nextStatus);
      setSpecialLogins((prev) =>
        prev.map((p) => (p.codeHash === pass.codeHash ? { ...p, status: nextStatus } : p)),
      );
      onToast(nextStatus === 'revoked' ? 'Special login revoked.' : 'Special login reactivated.');
    } catch {
      onToast('Could not update special login status.');
    }
  };

  const handleDeleteSpecialPass = async (codeHash: string) => {
    try {
      await deleteSpecialLoginPass(codeHash);
      setSpecialLogins((prev) => prev.filter((p) => p.codeHash !== codeHash));
      setConfirmDeletePassHash(null);
      if (viewingRedemptionsFor?.codeHash === codeHash) {
        setViewingRedemptionsFor(null);
        setRedemptions([]);
      }
      onToast('Deleted special login pass.');
    } catch {
      onToast('Could not delete special login pass.');
    }
  };

  const handleOpenRedemptions = async (pass: SpecialLoginRecord) => {
    setViewingRedemptionsFor(pass);
    setLoadingRedemptions(true);
    try {
      const list = await fetchRedemptionsForSpecialLogin(pass.codeHash);
      setRedemptions(list);
    } catch {
      setRedemptions([]);
      onToast('Could not load redemption history.');
    } finally {
      setLoadingRedemptions(false);
    }
  };

  const consoleUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data`;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 section-enter space-y-7">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-violet-300 mb-1.5 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
            Verified Owner · {currentUserEmail}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white">
            Owner Console &amp; Special Logins
          </h1>
          <p className="text-sm text-[#C4BDD6] mt-1">
            See every user, track sign-ins and exam activity, and issue special login passes backed live by Firebase.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {lastSyncedAt && (
            <span className="text-[11px] font-mono text-[#948BB0] mr-1">
              Synced {formatRelative(lastSyncedAt)}
            </span>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={users.length === 0}
            className="btn-ghost-dark inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            Export Users CSV
          </button>
          <button
            type="button"
            onClick={loadAll}
            disabled={isLoading}
            className="btn-violet inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-rose-400/35 bg-rose-500/12 text-sm text-rose-200 flex items-start gap-2.5"
        >
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-300 mt-0.5" />
          <span>{loadError}</span>
        </div>
      )}

      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-panel rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#A9A0C4]">
            <span>Total Users</span>
            <Users className="w-4 h-4 text-violet-300" />
          </div>
          <p className="font-mono text-3xl font-semibold text-white tabular-nums">
            {kpis.totalUsers}
          </p>
          <p className="text-[11px] text-[#948BB0]">
            {kpis.suspendedUsers > 0
              ? `${kpis.suspendedUsers} suspended · ${admins.length + 1} admin`
              : `${admins.length + 1} owner / admin account${admins.length > 0 ? 's' : ''}`}
          </p>
        </div>

        <div className="surface-panel rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#A9A0C4]">
            <span>Recorded Logins</span>
            <Clock className="w-4 h-4 text-violet-300" />
          </div>
          <p className="font-mono text-3xl font-semibold text-white tabular-nums">
            {kpis.totalLogins}
          </p>
          <p className="text-[11px] text-emerald-300/90 tabular-nums">
            {kpis.recentLogins24h} in last 24h
          </p>
        </div>

        <div className="surface-panel rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#A9A0C4]">
            <span>Special Logins</span>
            <KeyRound className="w-4 h-4 text-fuchsia-300" />
          </div>
          <p className="font-mono text-3xl font-semibold text-white tabular-nums">
            {kpis.activeSpecialPasses}
          </p>
          <p className="text-[11px] text-[#948BB0] tabular-nums">
            {kpis.totalRedemptions} total pass redemption{kpis.totalRedemptions === 1 ? '' : 's'}
          </p>
        </div>

        <div className="surface-panel rounded-xl p-5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#A9A0C4]">
            <span>Exams &amp; Avg Score</span>
            <BookOpen className="w-4 h-4 text-emerald-300" />
          </div>
          <p className="font-mono text-3xl font-semibold text-white tabular-nums">
            {kpis.totalExams}
            <span className="text-base text-violet-300 ml-2 font-medium">
              {kpis.totalAttempts > 0 ? `${kpis.avgScore}%` : '—'}
            </span>
          </p>
          <p className="text-[11px] text-[#948BB0] tabular-nums">
            {kpis.totalAttempts} graded practice attempt{kpis.totalAttempts === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-violet-300/15 pb-3">
        {(
          [
            { id: 'users', label: `Users (${users.length})`, icon: Users },
            { id: 'special', label: `Special Logins (${specialLogins.length})`, icon: KeyRound },
            { id: 'logins', label: `Login Activity (${loginEvents.length})`, icon: Clock },
            { id: 'database', label: 'Firebase Database', icon: Database },
          ] as Array<{ id: OwnerTab; label: string; icon: typeof Users }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-all cursor-pointer ${
                active
                  ? 'bg-violet-600/30 text-white border border-violet-400/40 shadow-[0_0_20px_-8px_rgba(139,92,246,0.8)]'
                  : 'text-[#A9A0C4] hover:text-white border border-transparent hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {isLoading && users.length === 0 ? (
        <div className="surface-panel rounded-2xl p-12 flex items-center justify-center gap-2.5 text-sm text-[#C4BDD6]">
          <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
          Loading users and database records from Firebase…
        </div>
      ) : null}

      {/* --- TAB 1: USERS DIRECTORY --- */}
      {activeTab === 'users' && !isLoading && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#948BB0] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search by name, email, UID, or special pass…"
                className="input-obsidian w-full pl-10 pr-3.5 py-2 text-sm rounded-lg"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'suspended', label: 'Suspended' },
                  { id: 'special', label: 'Special / VIP' },
                  { id: 'google', label: 'Google' },
                  { id: 'email_key', label: 'Email Key' },
                  { id: 'admins', label: 'Admins' },
                ] as Array<{ id: UserFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    userFilter === f.id
                      ? 'bg-violet-600/35 text-white border border-violet-400/35'
                      : 'text-[#A9A0C4] hover:text-white border border-violet-300/10 bg-[#100D1B]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="surface-panel rounded-2xl overflow-hidden">
            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#A9A0C4]">
                No users match your current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-violet-300/12 bg-[#110D1F] text-[11px] font-mono uppercase tracking-wider text-[#9F96BA]">
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Tier / Role</th>
                      <th className="py-3 px-4">Sign-In Method</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Logins</th>
                      <th className="py-3 px-4 text-right">Exams</th>
                      <th className="py-3 px-4">Last Seen</th>
                      <th className="py-3 px-4 text-right">Manage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-violet-300/10 text-sm">
                    {filteredUsers.map((u) => {
                      const isPrimaryOwner =
                        u.email.toLowerCase() === PRIMARY_OWNER_EMAIL.toLowerCase();
                      const isCoAdmin = adminUidSet.has(u.uid);
                      const userExamCount = examsByUser.get(u.uid)?.length ?? 0;
                      return (
                        <tr
                          key={u.uid}
                          onClick={() => setSelectedUserUid(u.uid)}
                          className="hover:bg-violet-500/8 transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-violet-600/25 border border-violet-400/35 flex items-center justify-center text-xs font-semibold text-violet-200 shrink-0">
                                {(u.displayName || u.email || 'U').slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-medium text-white truncate max-w-[200px] flex items-center gap-1.5">
                                  {u.displayName || 'Unnamed User'}
                                  {(isPrimaryOwner || isCoAdmin) && (
                                    <Shield className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                                  )}
                                </p>
                                <p className="text-xs text-[#9F96BA] truncate max-w-[220px]">
                                  {u.email || u.uid}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex flex-col gap-1 items-start">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-full border capitalize ${tierBadgeClass(
                                  u.accountTier,
                                )}`}
                              >
                                {isPrimaryOwner
                                  ? 'Owner'
                                  : isCoAdmin
                                    ? 'Co-Admin'
                                    : u.accountTier || 'standard'}
                              </span>
                              {u.specialLoginLabel && (
                                <span className="text-[10px] text-fuchsia-300/90 truncate max-w-[140px]">
                                  {u.specialLoginLabel}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#C4BDD6]">
                            {authMethodLabel(u.authMethod)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full border ${
                                u.status === 'suspended'
                                  ? 'bg-rose-500/15 text-rose-200 border-rose-400/35'
                                  : 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                              }`}
                            >
                              {u.status === 'suspended' ? 'Suspended' : 'Active'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs text-white tabular-nums">
                            {u.loginCount ?? 1}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs text-violet-200 tabular-nums">
                            {userExamCount}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#A9A0C4] whitespace-nowrap">
                            {formatRelative(u.lastLoginAt || u.updatedAt)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedUserUid(u.uid);
                              }}
                              className="btn-ghost-dark px-2.5 py-1 text-xs rounded-md cursor-pointer"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- TAB 2: SPECIAL LOGINS --- */}
      {activeTab === 'special' && (
        <div className="space-y-6">
          {revealedPass && (
            <div className="rounded-2xl border border-emerald-400/40 bg-emerald-500/10 p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-lg bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5 text-emerald-300" />
                  </div>
                  <div>
                    <p className="text-xs font-mono text-emerald-300">Save &amp; share now (shown once)</p>
                    <h3 className="text-lg font-semibold text-white">
                      {revealedPass.label} · {revealedPass.role.toUpperCase()}
                    </h3>
                    <p className="text-xs text-emerald-100/80 mt-0.5">
                      For security, only the SHA-256 hash is stored in Firebase. Copy this code now to share it with your user{revealedPass.email ? ` (${revealedPass.email})` : ''}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRevealedPass(null)}
                  className="text-emerald-200/70 hover:text-white cursor-pointer"
                  aria-label="Dismiss code banner"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-[#0A0812] border border-emerald-400/30">
                <code className="font-mono text-lg sm:text-xl font-semibold tracking-wider text-emerald-200 select-all flex-1">
                  {revealedPass.code}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy(revealedPass.code, 'revealed-code', 'Copied special login code.')}
                  className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer"
                >
                  {copiedId === 'revealed-code' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copy Code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const shareText = `You've been invited to EDWARDS ESCALE (${revealedPass.role.toUpperCase()} access).\n\n1. Open the app\n2. Choose the "Special Login" tab\n3. Enter code: ${revealedPass.code}${
                      revealedPass.email ? `\n4. Sign in with ${revealedPass.email}` : ''
                    }`;
                    handleCopy(shareText, 'revealed-invite', 'Copied ready-to-send invite message.');
                  }}
                  className="btn-violet inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer"
                >
                  {copiedId === 'revealed-invite' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copy Invite Message
                </button>
              </div>
            </div>
          )}

          {/* Create Special Login Form */}
          <div className="surface-panel rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Create Special Login Pass
                </h2>
                <p className="text-xs text-[#A9A0C4] mt-0.5">
                  Issue VIP, Student, or Reviewer login codes locked to a specific email or open for a cohort.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreatePass((v) => !v)}
                className="btn-ghost-dark px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer"
              >
                {showCreatePass ? 'Hide Form' : 'New Pass'}
              </button>
            </div>

            {showCreatePass && (
              <form onSubmit={handleCreateSpecialLogin} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                    Pass label *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={passLabel}
                    onChange={(e) => setPassLabel(e.target.value)}
                    placeholder="e.g. Honors Cohort VIP"
                    className="input-obsidian w-full px-3 py-2 text-sm rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                    Special login code *
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      maxLength={32}
                      value={passCode}
                      onChange={(e) => setPassCode(e.target.value.toUpperCase())}
                      className="input-obsidian flex-1 px-3 py-2 text-sm font-mono rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setPassCode(generateSpecialLoginCode('EES'))}
                      title="Generate a fresh random code"
                      className="btn-ghost-dark p-2 rounded-lg cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-4 h-4 text-violet-300" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                    Role / tier granted
                  </label>
                  <select
                    value={passRole}
                    onChange={(e) => setPassRole(e.target.value as SpecialLoginRole)}
                    className="input-obsidian w-full px-3 py-2 text-sm rounded-lg"
                  >
                    <option value="vip">VIP Access</option>
                    <option value="student">Student Pass</option>
                    <option value="reviewer">Reviewer / Guest</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                    Lock to email (optional)
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={passEmail}
                    onChange={(e) => setPassEmail(e.target.value)}
                    placeholder="Leave blank for any email"
                    className="input-obsidian w-full px-3 py-2 text-sm rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                    Max uses (1 – 500)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={passMaxUses}
                    onChange={(e) => setPassMaxUses(Number(e.target.value) || 1)}
                    className="input-obsidian w-full px-3 py-2 text-sm font-mono rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                    Expires on (optional)
                  </label>
                  <input
                    type="date"
                    value={passExpires}
                    onChange={(e) => setPassExpires(e.target.value)}
                    className="input-obsidian w-full px-3 py-2 text-sm rounded-lg"
                  />
                </div>

                <div className="md:col-span-2 lg:col-span-3 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-[#C4BDD6] mb-1.5">
                      Internal owner notes (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={passNotes}
                      onChange={(e) => setPassNotes(e.target.value)}
                      placeholder="Who you sent this pass to or why it was issued"
                      className="input-obsidian w-full px-3 py-2 text-sm rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isCreatingPass}
                    className="btn-violet inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    {isCreatingPass ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    Create Special Login
                  </button>
                </div>

                {passError && (
                  <div className="md:col-span-2 lg:col-span-3 p-3 rounded-lg border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-300" />
                    {passError}
                  </div>
                )}
              </form>
            )}
          </div>

          {/* Existing Special Logins Table */}
          <div className="surface-panel rounded-2xl overflow-hidden">
            {specialLogins.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <KeyRound className="w-8 h-8 text-violet-400/60 mx-auto" />
                <p className="text-sm text-white font-medium">No special logins issued yet</p>
                <p className="text-xs text-[#9F96BA]">
                  Use the form above to generate your first VIP, student, or reviewer pass.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-violet-300/12 bg-[#110D1F] text-[11px] font-mono uppercase tracking-wider text-[#9F96BA]">
                      <th className="py-3 px-4">Label &amp; Hint</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Restriction</th>
                      <th className="py-3 px-4">Uses</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Last Used</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-violet-300/10 text-sm">
                    {specialLogins.map((p) => {
                      const pct = Math.min(100, Math.round((p.usedCount / Math.max(1, p.maxUses)) * 100));
                      const expired = p.expiresAt ? new Date(p.expiresAt).getTime() <= Date.now() : false;
                      return (
                        <tr key={p.codeHash} className="hover:bg-violet-500/5 transition-colors">
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-white">{p.label}</p>
                            <p className="font-mono text-[11px] text-violet-300">{p.codeHint}</p>
                            {p.notes && (
                              <p className="text-[11px] text-[#948BB0] mt-0.5 truncate max-w-[200px]">
                                {p.notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex px-2 py-0.5 text-[11px] font-medium rounded-full border uppercase ${tierBadgeClass(
                                p.roleGranted,
                              )}`}
                            >
                              {p.roleGranted}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#C4BDD6]">
                            {p.assignedEmail ? (
                              <span className="truncate block max-w-[180px]" title={p.assignedEmail}>
                                {p.assignedEmail}
                              </span>
                            ) : (
                              <span className="text-[#948BB0]">Open cohort</span>
                            )}
                            {p.expiresAt && (
                              <span
                                className={`block text-[10px] mt-0.5 ${
                                  expired ? 'text-rose-300' : 'text-[#948BB0]'
                                }`}
                              >
                                {expired ? 'Expired ' : 'Exp. '}
                                {new Date(p.expiresAt).toLocaleDateString()}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 min-w-[120px]">
                            <div className="flex items-center justify-between text-xs font-mono text-white tabular-nums mb-1">
                              <span>
                                {p.usedCount}/{p.maxUses}
                              </span>
                              <span className="text-[10px] text-[#948BB0]">{pct}%</span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex px-2 py-0.5 text-[11px] font-medium rounded-full border ${
                                p.status === 'active' && !expired
                                  ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                                  : 'bg-rose-500/15 text-rose-200 border-rose-400/35'
                              }`}
                            >
                              {expired ? 'Expired' : p.status === 'active' ? 'Active' : 'Revoked'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#A9A0C4]">
                            {p.lastUsedAt ? (
                              <div>
                                <span>{formatRelative(p.lastUsedAt)}</span>
                                {p.lastUsedByEmail && (
                                  <span className="block text-[10px] text-[#948BB0] truncate max-w-[140px]">
                                    {p.lastUsedByEmail}
                                  </span>
                                )}
                              </div>
                            ) : (
                              'Unused'
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenRedemptions(p)}
                                className="btn-ghost-dark px-2.5 py-1 text-xs rounded-md cursor-pointer"
                              >
                                Users
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleSpecialStatus(p)}
                                className="btn-ghost-dark px-2.5 py-1 text-xs rounded-md cursor-pointer"
                              >
                                {p.status === 'active' ? 'Revoke' : 'Restore'}
                              </button>
                              {confirmDeletePassHash === p.codeHash ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSpecialPass(p.codeHash)}
                                  className="px-2.5 py-1 text-xs font-semibold rounded-md bg-rose-500/25 border border-rose-400/50 text-rose-100 cursor-pointer"
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePassHash(p.codeHash)}
                                  aria-label={`Delete ${p.label}`}
                                  className="p-1.5 rounded-md text-[#948BB0] hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- TAB 3: LOGIN ACTIVITY AUDIT LOG --- */}
      {activeTab === 'logins' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#948BB0] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={loginSearch}
                onChange={(e) => setLoginSearch(e.target.value)}
                placeholder="Search email, name, device, or pass hint…"
                className="input-obsidian w-full pl-10 pr-3.5 py-2 text-sm rounded-lg"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Sign-Ins' },
                  { id: 'google', label: 'Google' },
                  { id: 'email_key', label: 'Email + Key' },
                  { id: 'special_login', label: 'Special Login' },
                ] as Array<{ id: LoginMethodFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLoginFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    loginFilter === f.id
                      ? 'bg-violet-600/35 text-white border border-violet-400/35'
                      : 'text-[#A9A0C4] hover:text-white border border-violet-300/10 bg-[#100D1B]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="surface-panel rounded-2xl overflow-hidden">
            {filteredEvents.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#A9A0C4]">
                No sign-in activity recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-violet-300/12 bg-[#110D1F] text-[11px] font-mono uppercase tracking-wider text-[#9F96BA]">
                      <th className="py-3 px-4">Time</th>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Special Pass</th>
                      <th className="py-3 px-4">Device</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-violet-300/10 text-xs sm:text-sm">
                    {filteredEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-violet-500/5">
                        <td className="py-3 px-4 font-mono text-xs text-[#C4BDD6] whitespace-nowrap">
                          {formatDateTime(ev.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-white">{ev.displayName || 'User'}</p>
                          <p className="text-xs text-[#9F96BA]">{ev.email}</p>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2 py-0.5 text-[11px] font-medium rounded-full border ${
                              ev.authMethod === 'special_login'
                                ? 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-400/35'
                                : 'bg-violet-500/15 text-violet-200 border-violet-400/35'
                            }`}
                          >
                            {authMethodLabel(ev.authMethod)}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-fuchsia-200/90">
                          {ev.specialLoginHint || '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#A9A0C4]">{ev.deviceSummary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- TAB 4: FIREBASE DATABASE OVERVIEW --- */}
      {activeTab === 'database' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 surface-panel rounded-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Connected Firebase Firestore
                </h2>
                <p className="text-xs text-[#A9A0C4] mt-0.5">
                  All user accounts, special login passes, audit logs, exams, and scores sync live with your Firebase project.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-medium text-emerald-200 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Connected
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0D0A17] border border-violet-300/12">
                <span className="text-[#9F96BA]">Project ID</span>
                <code className="font-mono text-violet-200">{firebaseConfig.projectId}</code>
              </div>
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0D0A17] border border-violet-300/12">
                <span className="text-[#9F96BA]">Firestore Database ID</span>
                <code className="font-mono text-violet-200 truncate max-w-[320px]">
                  {firebaseConfig.firestoreDatabaseId}
                </code>
              </div>
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0D0A17] border border-violet-300/12">
                <span className="text-[#9F96BA]">Auth Domain</span>
                <code className="font-mono text-violet-200">{firebaseConfig.authDomain}</code>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-violet inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Firebase Console
              </a>
              <button
                type="button"
                onClick={() => handleCopy(consoleUrl, 'db-url', 'Copied Firebase Console URL.')}
                className="btn-ghost-dark inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer"
              >
                {copiedId === 'db-url' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                Copy Console Link
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 surface-panel rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-white">Collection Counts</h3>
            <div className="space-y-2.5 text-sm">
              {[
                { name: 'users', desc: 'Profiles, roles & login counters', count: users.length },
                { name: 'admins', desc: 'Co-admin grants', count: admins.length },
                { name: 'specialLogins', desc: 'Hashed special login passes', count: specialLogins.length },
                { name: 'loginEvents', desc: 'Immutable sign-in audit trail', count: loginEvents.length },
                { name: 'exams', desc: 'Generated tiered exam papers', count: exams.length },
                { name: 'testAttempts', desc: 'Graded practice score records', count: attempts.length },
              ].map((col) => (
                <div
                  key={col.name}
                  className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0D0A17] border border-violet-300/10"
                >
                  <div>
                    <code className="text-xs font-mono text-violet-200">/{col.name}</code>
                    <p className="text-[11px] text-[#948BB0]">{col.desc}</p>
                  </div>
                  <span className="font-mono text-base font-semibold text-white tabular-nums">
                    {col.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL: REDEMPTIONS FOR SPECIAL LOGIN --- */}
      {viewingRedemptionsFor && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setViewingRedemptionsFor(null)}
        >
          <div
            className="max-w-lg w-full surface-panel rounded-2xl p-6 space-y-4 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-fuchsia-300">{viewingRedemptionsFor.codeHint}</p>
                <h3 className="font-display text-xl font-semibold text-white">
                  {viewingRedemptionsFor.label} — Redemptions
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingRedemptionsFor(null)}
                className="text-[#A9A0C4] hover:text-white cursor-pointer"
                aria-label="Close redemptions modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingRedemptions ? (
              <div className="py-8 flex items-center justify-center gap-2 text-sm text-[#C4BDD6]">
                <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                Loading redemptions…
              </div>
            ) : redemptions.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#9F96BA]">
                Nobody has redeemed this special login pass yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {redemptions.map((r) => (
                  <div
                    key={r.uid}
                    className="p-3.5 rounded-xl bg-[#0D0A17] border border-violet-300/15 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">
                        {r.displayName || 'User'}
                      </p>
                      <p className="text-xs text-[#9F96BA] truncate">{r.email}</p>
                    </div>
                    <span className="text-[11px] font-mono text-[#A9A0C4] shrink-0">
                      {formatDateTime(r.redeemedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- SLIDE-OVER DRAWER: USER DETAIL INSPECTOR --- */}
      {selectedUser && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex justify-end"
          onClick={() => {
            setSelectedUserUid(null);
            setConfirmDeleteUid(null);
          }}
        >
          <div
            className="w-full max-w-lg h-full bg-[#0C0915] border-l border-violet-300/20 shadow-2xl overflow-y-auto p-6 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-full bg-violet-600/30 border border-violet-400/40 flex items-center justify-center text-base font-semibold text-violet-100 shrink-0">
                  {(selectedUser.displayName || selectedUser.email || 'U').slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-semibold text-white truncate">
                    {selectedUser.displayName || 'Unnamed User'}
                  </h2>
                  <p className="text-xs text-[#A9A0C4] truncate">{selectedUser.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedUserUid(null);
                  setConfirmDeleteUid(null);
                }}
                className="text-[#A9A0C4] hover:text-white cursor-pointer"
                aria-label="Close user inspector"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Metadata grid */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#141024] border border-violet-300/12">
                <span className="text-[#948BB0] block">Status</span>
                <span
                  className={`font-semibold ${
                    selectedUser.status === 'suspended' ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {selectedUser.status === 'suspended' ? 'Suspended' : 'Active'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#141024] border border-violet-300/12">
                <span className="text-[#948BB0] block">Sign-In Method</span>
                <span className="font-semibold text-white">
                  {authMethodLabel(selectedUser.authMethod)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#141024] border border-violet-300/12">
                <span className="text-[#948BB0] block">Total Logins</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  {selectedUser.loginCount ?? 1}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#141024] border border-violet-300/12">
                <span className="text-[#948BB0] block">Access Key Hint</span>
                <span className="font-mono text-violet-200">
                  {selectedUser.accessKeyHint || 'None'}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-[#141024] border border-violet-300/12 col-span-2">
                <span className="text-[#948BB0] block">Firebase UID</span>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <code className="font-mono text-[11px] text-violet-200 truncate">
                    {selectedUser.uid}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedUser.uid, 'drawer-uid', 'Copied UID.')}
                    className="text-violet-300 hover:text-white cursor-pointer shrink-0"
                    aria-label="Copy UID"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {selectedUser.specialLoginLabel && (
                <div className="p-3 rounded-lg bg-fuchsia-500/10 border border-fuchsia-400/25 col-span-2">
                  <span className="text-fuchsia-300/80 block">Redeemed Special Login</span>
                  <span className="font-medium text-fuchsia-100">{selectedUser.specialLoginLabel}</span>
                </div>
              )}
              <div className="p-3 rounded-lg bg-[#141024] border border-violet-300/12">
                <span className="text-[#948BB0] block">Joined</span>
                <span className="text-[#E2DAF5]">{formatDateTime(selectedUser.createdAt)}</span>
              </div>
              <div className="p-3 rounded-lg bg-[#141024] border border-violet-300/12">
                <span className="text-[#948BB0] block">Last Login</span>
                <span className="text-[#E2DAF5]">
                  {formatDateTime(selectedUser.lastLoginAt || selectedUser.updatedAt)}
                </span>
              </div>
            </div>

            {/* Owner Controls */}
            <div className="space-y-3 pt-2 border-t border-violet-300/15">
              <h3 className="text-xs font-mono uppercase tracking-wider text-violet-300">
                Owner Controls
              </h3>

              <div className="flex items-center justify-between gap-3">
                <label className="text-xs text-[#C4BDD6]">Account tier</label>
                <select
                  disabled={mutatingUid === selectedUser.uid}
                  value={selectedUser.accountTier || 'standard'}
                  onChange={(e) => handleChangeTier(selectedUser, e.target.value as AccountTier)}
                  className="input-obsidian px-3 py-1.5 text-xs rounded-md"
                >
                  <option value="standard">Standard</option>
                  <option value="student">Student</option>
                  <option value="vip">VIP</option>
                  <option value="reviewer">Reviewer</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={
                    mutatingUid === selectedUser.uid ||
                    selectedUser.email.toLowerCase() === PRIMARY_OWNER_EMAIL.toLowerCase()
                  }
                  onClick={() => handleToggleSuspend(selectedUser)}
                  className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer disabled:opacity-45"
                >
                  {selectedUser.status === 'suspended' ? (
                    <>
                      <UserCheck className="w-3.5 h-3.5 text-emerald-300" />
                      Reactivate Account
                    </>
                  ) : (
                    <>
                      <Ban className="w-3.5 h-3.5 text-rose-300" />
                      Suspend Account
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={
                    mutatingUid === selectedUser.uid ||
                    selectedUser.email.toLowerCase() === PRIMARY_OWNER_EMAIL.toLowerCase()
                  }
                  onClick={() => handleToggleCoAdmin(selectedUser)}
                  className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer disabled:opacity-45"
                >
                  <Shield className="w-3.5 h-3.5 text-violet-300" />
                  {adminUidSet.has(selectedUser.uid) ? 'Revoke Co-Admin' : 'Grant Co-Admin'}
                </button>

                {selectedUser.email.toLowerCase() !== PRIMARY_OWNER_EMAIL.toLowerCase() && (
                  confirmDeleteUid === selectedUser.uid ? (
                    <button
                      type="button"
                      disabled={mutatingUid === selectedUser.uid}
                      onClick={() => handleDeleteUser(selectedUser)}
                      className="px-3 py-2 text-xs font-semibold rounded-md bg-rose-500/25 border border-rose-400/50 text-rose-100 cursor-pointer"
                    >
                      Confirm Delete Profile
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteUid(selectedUser.uid)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md text-rose-300 hover:bg-rose-500/10 border border-rose-400/25 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove Profile
                    </button>
                  )
                )}
              </div>
            </div>

            {/* User Exams */}
            <div className="space-y-2.5 pt-2 border-t border-violet-300/15">
              <h3 className="text-xs font-mono uppercase tracking-wider text-violet-300">
                Generated Exams ({examsByUser.get(selectedUser.uid)?.length ?? 0})
              </h3>
              {(examsByUser.get(selectedUser.uid) ?? []).length === 0 ? (
                <p className="text-xs text-[#948BB0]">No exams generated yet.</p>
              ) : (
                <div className="space-y-2">
                  {(examsByUser.get(selectedUser.uid) ?? []).slice(0, 6).map((ex) => (
                    <div
                      key={ex.id}
                      className="p-3 rounded-lg bg-[#141024] border border-violet-300/12 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-white truncate">{ex.examTitle}</p>
                        <p className="text-[11px] text-[#948BB0]">
                          {ex.courseCode} · {ex.questions.length} Qs
                        </p>
                      </div>
                      <span className="font-mono text-violet-200 shrink-0">
                        {typeof ex.lastScorePercentage === 'number'
                          ? `${Math.round(ex.lastScorePercentage)}%`
                          : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* User Attempts */}
            <div className="space-y-2.5 pt-2 border-t border-violet-300/15">
              <h3 className="text-xs font-mono uppercase tracking-wider text-violet-300">
                Recent Scores ({attemptsByUser.get(selectedUser.uid)?.length ?? 0})
              </h3>
              {(attemptsByUser.get(selectedUser.uid) ?? []).length === 0 ? (
                <p className="text-xs text-[#948BB0]">No graded attempts yet.</p>
              ) : (
                <div className="space-y-2">
                  {(attemptsByUser.get(selectedUser.uid) ?? []).slice(0, 6).map((att) => (
                    <div
                      key={att.id}
                      className="p-3 rounded-lg bg-[#141024] border border-violet-300/12 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-white truncate">{att.examTitle}</p>
                        <p className="text-[11px] text-[#948BB0]">
                          {att.filterTier.toUpperCase()} · {formatRelative(att.completedAt)}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-emerald-300 shrink-0">
                        {Math.round(att.percentage)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* User Login History */}
            <div className="space-y-2.5 pt-2 border-t border-violet-300/15">
              <h3 className="text-xs font-mono uppercase tracking-wider text-violet-300">
                Recent Logins ({eventsByUser.get(selectedUser.uid)?.length ?? 0})
              </h3>
              {(eventsByUser.get(selectedUser.uid) ?? []).length === 0 ? (
                <p className="text-xs text-[#948BB0]">No login audit entries yet.</p>
              ) : (
                <div className="space-y-2">
                  {(eventsByUser.get(selectedUser.uid) ?? []).slice(0, 8).map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded-lg bg-[#141024] border border-violet-300/10 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="text-[#E2DAF5]">
                        {authMethodLabel(ev.authMethod)} · {ev.deviceSummary}
                      </span>
                      <span className="font-mono text-[#948BB0] shrink-0">
                        {formatRelative(ev.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
