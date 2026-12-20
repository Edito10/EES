import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { updatePassword } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { generateAccessKey, getAccessKeyHint, hashAccessKey } from '../lib/accessKey';
import {
  recordUserLoginActivity,
  redeemSpecialLoginCode,
  updateUserAccessKey,
} from '../lib/firestoreService';
import type { GeneratedExam, TestAttemptRecord, UserProfile } from '../types/exam';
import { difficultyLabel, formatDateShort } from '../utils/export';

interface DashboardViewProps {
  profile: UserProfile | null;
  exams: GeneratedExam[];
  attempts: TestAttemptRecord[];
  onProfileUpdated: (next: UserProfile) => void;
  onStartExam: (exam: GeneratedExam, targetView: 'paper' | 'practice') => void;
  onDeleteAttempt: (attemptId: string) => void;
  onSignOut: () => void;
  onGoGenerate: () => void;
  onToast: (message: string) => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

export function DashboardView({
  profile,
  exams,
  attempts,
  onProfileUpdated,
  onStartExam,
  onDeleteAttempt,
  onSignOut,
  onGoGenerate,
  onToast,
}: DashboardViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isRotatingKey, setIsRotatingKey] = useState(false);
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [specialCode, setSpecialCode] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [specialError, setSpecialError] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const totalTests = attempts.length;
    const avgScore =
      totalTests > 0
        ? Math.round(attempts.reduce((sum, a) => sum + a.percentage, 0) / totalTests)
        : 0;
    const bestScore =
      totalTests > 0 ? Math.max(...attempts.map((a) => Math.round(a.percentage))) : 0;

    const easyEarned = attempts.reduce((s, a) => s + a.byTier.easy.earned, 0);
    const easyTotal = attempts.reduce((s, a) => s + a.byTier.easy.total, 0);
    const medEarned = attempts.reduce((s, a) => s + a.byTier.medium.earned, 0);
    const medTotal = attempts.reduce((s, a) => s + a.byTier.medium.total, 0);
    const hardEarned = attempts.reduce((s, a) => s + a.byTier.hard.earned, 0);
    const hardTotal = attempts.reduce((s, a) => s + a.byTier.hard.total, 0);

    const tierData = [
      {
        name: 'Easy',
        score: easyTotal > 0 ? Math.round((easyEarned / easyTotal) * 100) : 0,
        color: '#34D399',
      },
      {
        name: 'Medium',
        score: medTotal > 0 ? Math.round((medEarned / medTotal) * 100) : 0,
        color: '#FBBF24',
      },
      {
        name: 'Hard',
        score: hardTotal > 0 ? Math.round((hardEarned / hardTotal) * 100) : 0,
        color: '#FB7185',
      },
    ];

    const trendData = [...attempts]
      .reverse()
      .slice(-15)
      .map((a, idx) => ({
        label: `#${idx + 1}`,
        title: a.examTitle,
        date: formatDateShort(a.completedAt),
        score: Math.round(a.percentage),
      }));

    return { totalTests, avgScore, bestScore, tierData, trendData };
  }, [attempts]);

  const handleRotateAccessKey = async () => {
    if (!profile || !auth.currentUser) return;
    setKeyError(null);
    setIsRotatingKey(true);
    try {
      const nextKey = generateAccessKey();
      const nextHint = getAccessKeyHint(nextKey);
      const nextHash = await hashAccessKey(nextKey, profile.uid);

      if (profile.authMethod === 'email_key') {
        await updatePassword(auth.currentUser, nextKey);
      }

      await updateUserAccessKey({
        uid: profile.uid,
        accessKeyEnabled: true,
        accessKeyHint: nextHint,
        accessKeyHash: nextHash,
        requireKeyOnOpen: profile.requireKeyOnOpen,
      });

      onProfileUpdated({
        ...profile,
        accessKeyEnabled: true,
        accessKeyHint: nextHint,
        accessKeyHash: nextHash,
        accessKeyUpdatedAt: new Date().toISOString(),
      });
      setFreshKey(nextKey);
      onToast('Generated a new personal access key.');
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/requires-recent-login') {
        setKeyError('For security, please sign out and sign back in before rotating your login key.');
      } else {
        setKeyError(err instanceof Error ? err.message : 'Unable to rotate your access key.');
      }
    } finally {
      setIsRotatingKey(false);
    }
  };

  const handleToggleRequireKey = async () => {
    if (!profile) return;
    setKeyError(null);
    const nextRequire = !profile.requireKeyOnOpen;
    try {
      await updateUserAccessKey({
        uid: profile.uid,
        accessKeyEnabled: profile.accessKeyEnabled,
        accessKeyHint: profile.accessKeyHint,
        accessKeyHash: profile.accessKeyHash,
        requireKeyOnOpen: nextRequire,
      });
      onProfileUpdated({ ...profile, requireKeyOnOpen: nextRequire });
      onToast(
        nextRequire
          ? 'Access key lock enabled when opening the app.'
          : 'Access key lock disabled.',
      );
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Could not update preference.');
    }
  };

  const copyFreshKey = async () => {
    if (!freshKey) return;
    try {
      await navigator.clipboard.writeText(freshKey);
      setCopied(true);
      onToast('Copied new access key.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('Clipboard unavailable.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-8 section-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-violet-300/15">
        <div>
          <p className="text-xs font-medium text-violet-300/80 mb-1">
            {profile?.email || auth.currentUser?.email || 'Account'}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight display-purple-gradient">
            Score Dashboard
          </h1>
          <p className="text-sm text-[#A9A0C4] mt-1">
            Track your previous test scores, difficulty mastery, and personal access key.
          </p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="btn-ghost-dark inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md self-start sm:self-auto cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="surface-panel rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-violet-300/12">
        <div className="p-6">
          <p className="text-xs text-[#948BB0] mb-1">Tests Completed</p>
          <p className="font-mono text-3xl font-semibold text-white tabular-nums">
            {metrics.totalTests}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-[#948BB0] mb-1">Average Score</p>
          <p className="font-mono text-3xl font-semibold text-violet-300 tabular-nums">
            {metrics.totalTests > 0 ? `${metrics.avgScore}%` : '—'}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-[#948BB0] mb-1">Best Score</p>
          <p className="font-mono text-3xl font-semibold text-emerald-300 tabular-nums">
            {metrics.totalTests > 0 ? `${metrics.bestScore}%` : '—'}
          </p>
        </div>
        <div className="p-6">
          <p className="text-xs text-[#948BB0] mb-1">Saved Exams</p>
          <p className="font-mono text-3xl font-semibold text-white tabular-nums">
            {exams.length}
          </p>
        </div>
      </div>

      {/* Charts */}
      {attempts.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 surface-panel rounded-2xl p-6">
            <div className="mb-4">
              <h2 className="font-display text-xl font-semibold text-white">Score Trend</h2>
              <p className="text-xs text-[#948BB0] mt-0.5">
                Your last {metrics.trendData.length} completed practice tests
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={metrics.trendData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(167,139,250,0.14)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A9A0C4' }} stroke="rgba(167,139,250,0.2)" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#A9A0C4' }} unit="%" stroke="rgba(167,139,250,0.2)" />
                  <Tooltip
                    formatter={(value) => [`${String(value)}%`, 'Score']}
                    labelFormatter={(_, payload) => {
                      const item = payload?.[0]?.payload as { title?: string; date?: string } | undefined;
                      return item ? `${item.title} · ${item.date}` : '';
                    }}
                    contentStyle={{
                      backgroundColor: '#161226',
                      borderRadius: '8px',
                      border: '1px solid rgba(167,139,250,0.3)',
                      color: '#F5F3FF',
                      fontSize: '12px',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="score"
                    stroke="#A78BFA"
                    strokeWidth={2.75}
                    dot={{ r: 4, fill: '#C4B5FD', stroke: '#7C3AED', strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: '#DDD6FE' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-5 surface-panel rounded-2xl p-6">
            <div className="mb-4">
              <h2 className="font-display text-xl font-semibold text-white">
                Accuracy by Difficulty
              </h2>
              <p className="text-xs text-[#948BB0] mt-0.5">
                Average points earned across all tests
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.tierData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(167,139,250,0.14)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#DDD6F3' }} stroke="rgba(167,139,250,0.2)" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#A9A0C4' }} unit="%" stroke="rgba(167,139,250,0.2)" />
                  <Tooltip
                    formatter={(value) => [`${String(value)}%`, 'Accuracy']}
                    contentStyle={{
                      backgroundColor: '#161226',
                      borderRadius: '8px',
                      border: '1px solid rgba(167,139,250,0.3)',
                      color: '#F5F3FF',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="score" radius={[6, 6, 0, 0]} maxBarSize={56}>
                    {metrics.tierData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        <div className="surface-panel rounded-2xl p-10 text-center">
          <h2 className="font-display text-xl font-semibold text-white mb-2">
            No test scores recorded yet
          </h2>
          <p className="text-sm text-[#A9A0C4] mb-5 max-w-md mx-auto">
            Complete a practice exam to unlock your score trend chart and Easy / Medium / Hard accuracy breakdown.
          </p>
          <button
            type="button"
            onClick={exams.length > 0 ? () => onStartExam(exams[0], 'practice') : onGoGenerate}
            className="btn-violet inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold rounded-md cursor-pointer"
          >
            <Play className="w-4 h-4" />
            {exams.length > 0 ? 'Start Practice Exam' : 'Upload Course PDF'}
          </button>
        </div>
      )}

      {/* Previous Test Scores Table */}
      {attempts.length > 0 && (
        <section className="surface-panel rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-violet-300/15">
            <h2 className="font-display text-xl font-semibold text-white">
              Previous Test Scores
            </h2>
            <p className="text-xs text-[#948BB0] mt-0.5">
              Every completed practice attempt saved to your Firebase account
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-violet-300/15 bg-[#0C0A14] text-xs font-medium text-[#A9A0C4]">
                  <th className="py-3 px-6">Exam</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Mode</th>
                  <th className="py-3 px-4 text-right">Points</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-4 text-right">Time</th>
                  <th className="py-3 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-violet-300/10 text-sm">
                {attempts.map((a) => {
                  const linkedExam = exams.find((e) => e.id === a.examId);
                  const scoreColor =
                    a.percentage >= 80
                      ? 'text-emerald-300'
                      : a.percentage >= 55
                        ? 'text-amber-300'
                        : 'text-rose-300';
                  const confirming = confirmDeleteId === a.id;

                  return (
                    <tr key={a.id} className="hover:bg-violet-600/10 transition-colors">
                      <td className="py-3.5 px-6">
                        <p className="font-medium text-white truncate max-w-xs">{a.examTitle}</p>
                        <p className="text-xs font-mono text-violet-300/80">{a.courseCode}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#C4BDD6] whitespace-nowrap font-mono tabular-nums">
                        {formatDateShort(a.completedAt)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#C4BDD6] whitespace-nowrap">
                        {a.filterTier === 'all'
                          ? 'Full Exam'
                          : a.filterTier === 'missed'
                            ? 'Missed Review'
                            : difficultyLabel(a.filterTier)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-right font-mono tabular-nums text-[#DDD6F3] whitespace-nowrap">
                        {Math.round(a.earnedPoints * 10) / 10} / {a.totalPoints}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-sm text-right font-mono font-semibold tabular-nums whitespace-nowrap ${scoreColor}`}
                      >
                        {Math.round(a.percentage)}%
                      </td>
                      <td className="py-3.5 px-4 text-xs text-right font-mono tabular-nums text-[#948BB0] whitespace-nowrap">
                        {formatDuration(a.elapsedSeconds)}
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {linkedExam && (
                            <button
                              type="button"
                              onClick={() => onStartExam(linkedExam, 'practice')}
                              className="text-xs font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
                            >
                              Retake
                            </button>
                          )}
                          {confirming ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteAttempt(a.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="text-xs font-medium text-rose-300 cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-[#948BB0] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(a.id)}
                              aria-label="Delete attempt"
                              className="p-1 text-[#887EA6] hover:text-rose-300 rounded cursor-pointer"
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
        </section>
      )}

      {/* Personal Access Key & Account Settings */}
      {profile && (
        <section className="surface-panel rounded-2xl p-6 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-violet-400" />
                Personal Access Key
              </h2>
              <p className="text-xs text-[#A9A0C4] mt-1">
                {profile.authMethod === 'email_key'
                  ? 'Used together with your email whenever you sign into EDWARDS ESCALE.'
                  : 'An extra personal key you can require when opening EDWARDS ESCALE.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRotateAccessKey}
              disabled={isRotatingKey}
              className="btn-ghost-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md self-start sm:self-auto cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRotatingKey ? 'animate-spin' : ''}`} />
              Generate New Key
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-violet-300/15">
            <div>
              <p className="text-xs text-[#948BB0]">Active Key Hint</p>
              <p className="font-mono text-sm font-semibold text-violet-200 mt-0.5">
                {profile.accessKeyHint || 'Not generated yet'}
              </p>
            </div>

            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#C4BDD6] cursor-pointer">
              <input
                type="checkbox"
                checked={profile.requireKeyOnOpen}
                onChange={handleToggleRequireKey}
                className="w-4 h-4 rounded border-violet-400/40 bg-[#0C0A14] accent-violet-500"
              />
              Require my access key when reopening this app
            </label>
          </div>

          {freshKey && (
            <div className="p-4 rounded-lg bg-emerald-500/12 border border-emerald-400/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-300 mb-0.5">
                  New key generated — save it now
                </p>
                <code className="font-mono text-base font-semibold text-white select-all">
                  {freshKey}
                </code>
              </div>
              <button
                type="button"
                onClick={copyFreshKey}
                className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer self-start sm:self-auto"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Key'}
              </button>
            </div>
          )}

          {keyError && (
            <div
              role="alert"
              className="p-3 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{keyError}</span>
            </div>
          )}

          {/* Special Login Code Redemption */}
          <div className="pt-5 border-t border-violet-300/15 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-fuchsia-300" />
                  Special Login Pass
                </h3>
                <p className="text-xs text-[#A9A0C4] mt-0.5">
                  {profile.specialLoginLabel
                    ? `Active pass: ${profile.specialLoginLabel} (${(profile.accountTier || 'standard').toUpperCase()})`
                    : 'Have a special VIP, student, or reviewer code from the owner? Redeem it here.'}
                </p>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono uppercase border border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-200">
                {profile.accountTier || 'standard'}
              </span>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!auth.currentUser || !specialCode.trim()) return;
                setSpecialError(null);
                setIsRedeeming(true);
                try {
                  const res = await redeemSpecialLoginCode({
                    rawCode: specialCode,
                    uid: auth.currentUser.uid,
                    email: auth.currentUser.email || profile.email,
                    emailVerified: Boolean(auth.currentUser.emailVerified),
                    displayName: profile.displayName || auth.currentUser.displayName || 'Student',
                  });
                  await recordUserLoginActivity({
                    uid: auth.currentUser.uid,
                    email: auth.currentUser.email || profile.email,
                    displayName: profile.displayName,
                    authMethod: 'special_login',
                    specialLoginHint: res.codeHint,
                    bumpProfileCounter: false,
                  });
                  onProfileUpdated({
                    ...profile,
                    accountTier: res.roleGranted,
                    specialLoginHash: res.codeHash,
                    specialLoginLabel: res.label,
                  });
                  setSpecialCode('');
                  onToast(`Special pass "${res.label}" activated (${res.roleGranted.toUpperCase()}).`);
                } catch (err) {
                  setSpecialError(
                    err instanceof Error ? err.message : 'Could not redeem that special code.',
                  );
                } finally {
                  setIsRedeeming(false);
                }
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                value={specialCode}
                onChange={(e) => setSpecialCode(e.target.value.toUpperCase())}
                placeholder="EES-XXXX-XXXX-XXXX"
                maxLength={36}
                className="input-obsidian flex-1 px-3.5 py-2 text-xs font-mono rounded-md placeholder:font-sans"
              />
              <button
                type="submit"
                disabled={isRedeeming || !specialCode.trim()}
                className="btn-violet px-4 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isRedeeming ? 'Checking…' : 'Activate Code'}
              </button>
            </form>

            {specialError && (
              <div
                role="alert"
                className="p-3 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                <span>{specialError}</span>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
