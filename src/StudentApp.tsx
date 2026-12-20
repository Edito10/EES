import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Loader2, LogOut, ShieldAlert } from 'lucide-react';
import { AuthGateView } from './components/AuthGateView';
import { AccessKeyLockScreen } from './components/AccessKeyLockScreen';
import { Header } from './components/Header';
import { GenerateView } from './components/GenerateView';
import { ExamPaperView } from './components/ExamPaperView';
import { PracticeView } from './components/PracticeView';
import { DashboardView } from './components/DashboardView';
import { LibraryView } from './components/LibraryView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { AppLogo } from './components/AppLogo';
import { auth } from './lib/firebase';
import {
  deleteExamFromFirestore,
  deleteTestAttempt,
  fetchUserAttempts,
  fetchUserExams,
  fetchUserProfile,
  recordTestAttempt,
  saveExamToFirestore,
  updateExamQuestionsInFirestore,
} from './lib/firestoreService';
import type {
  AppView,
  DifficultyTier,
  ExamConfig,
  GeneratedExam,
  PracticeResult,
  QuestionDiagram,
  TestAttemptRecord,
  UserProfile,
} from './types/exam';

const UNLOCK_SESSION_KEY = 'edwards_escale_student_unlocked_uid';

const DEFAULT_CONFIG: ExamConfig = {
  easyCount: 4,
  mediumCount: 4,
  hardCount: 3,
  questionTypes: ['mcq', 'short_answer', 'essay'],
  focusNotes: '',
  customTitle: '',
  customCourseCode: '',
  includeDiagrams: true,
};

function readInitialViewFromUrl(): AppView {
  if (typeof window === 'undefined') return 'generate';
  const param = new URLSearchParams(window.location.search).get('view');
  if (param === 'dashboard' || param === 'library' || param === 'generate') {
    return param;
  }
  return 'generate';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const stripped = result.includes(',') ? result.split(',')[1] : result;
      resolve(stripped);
    };
    reader.onerror = () => reject(new Error('Could not read the selected PDF file.'));
    reader.readAsDataURL(file);
  });
}

function StudentWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(true);

  const [activeView, setActiveView] = useState<AppView>(readInitialViewFromUrl);
  const [config, setConfig] = useState<ExamConfig>(DEFAULT_CONFIG);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [triggerFilePickerSignal, setTriggerFilePickerSignal] = useState(0);

  const [exams, setExams] = useState<GeneratedExam[]>([]);
  const [attempts, setAttempts] = useState<TestAttemptRecord[]>([]);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [practiceTier, setPracticeTier] = useState<'all' | DifficultyTier>('all');

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStage, setGenerationStage] = useState('');
  const [genError, setGenError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const activeExam = exams.find((e) => e.id === activeExamId) ?? null;

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setProfile(null);
        setProfileLoaded(false);
        setIsUnlocked(true);
        setExams([]);
        setAttempts([]);
        setActiveExamId(null);
        setActiveView('generate');
        try {
          sessionStorage.removeItem(UNLOCK_SESSION_KEY);
        } catch {
          // ignore
        }
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    const loadUserWorkspace = async () => {
      setProfileLoaded(false);
      const [loadedProfile, loadedExams, loadedAttempts] = await Promise.all([
        fetchUserProfile(user.uid).catch(() => null),
        fetchUserExams(user.uid).catch(() => [] as GeneratedExam[]),
        fetchUserAttempts(user.uid).catch(() => [] as TestAttemptRecord[]),
      ]);
      if (cancelled) return;

      setProfile(loadedProfile);
      setProfileLoaded(true);
      setExams(loadedExams);
      setAttempts(loadedAttempts);
      if (loadedExams.length > 0 && !activeExamId) {
        setActiveExamId(loadedExams[0].id);
      }

      if (loadedProfile?.requireKeyOnOpen && loadedProfile.accessKeyHash) {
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
    };

    void loadUserWorkspace();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      showToast('Signed out.');
    } catch {
      showToast('Could not sign out right now.');
    }
  };

  const handleStartUpload = () => {
    setActiveView('generate');
    setTriggerFilePickerSignal((prev) => prev + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGenerateExam = async () => {
    if (!user || !selectedFile) {
      setGenError('Please choose a PDF file before generating questions.');
      return;
    }

    setGenError(null);
    setIsGenerating(true);
    setGenerationStage('Reading course PDF…');

    try {
      const pdfBase64 = await readFileAsBase64(selectedFile);
      setGenerationStage(
        config.includeDiagrams
          ? 'Generating tiered questions and diagrams…'
          : 'Generating tiered questions…',
      );

      const response = await fetch('/api/generate-exam', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pdfBase64,
          fileName: selectedFile.name,
          easyCount: config.easyCount,
          mediumCount: config.mediumCount,
          hardCount: config.hardCount,
          questionTypes: config.questionTypes,
          focusNotes: config.focusNotes,
          customTitle: config.customTitle,
          customCourseCode: config.customCourseCode,
          includeDiagrams: config.includeDiagrams,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        exam?: GeneratedExam;
        error?: string;
      };

      if (!response.ok || !payload.exam) {
        throw new Error(payload.error || 'Could not generate an exam from this PDF.');
      }

      setGenerationStage('Saving exam to your Firebase library…');
      const saved = await saveExamToFirestore(user.uid, payload.exam);

      setExams((prev) => [saved, ...prev]);
      setActiveExamId(saved.id);
      setSelectedFile(null);
      setActiveView('paper');
      showToast('Exam generated and saved to your library.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : 'Something went wrong while generating the exam.',
      );
    } finally {
      setIsGenerating(false);
      setGenerationStage('');
    }
  };

  const handleUpdateQuestionDiagram = async (
    questionId: string,
    diagram: QuestionDiagram | null,
  ) => {
    if (!activeExam) return;
    const nextQuestions = activeExam.questions.map((q) => {
      if (q.id !== questionId) return q;
      if (diagram) return { ...q, diagram };
      const copy = { ...q };
      delete copy.diagram;
      return copy;
    });

    const nextExam: GeneratedExam = { ...activeExam, questions: nextQuestions };
    setExams((prev) => prev.map((e) => (e.id === activeExam.id ? nextExam : e)));
    try {
      await updateExamQuestionsInFirestore(activeExam.id, nextQuestions);
    } catch {
      showToast('Diagram updated locally; could not sync to Firebase right now.');
    }
  };

  const handleSavePracticeResult = async (
    result: PracticeResult,
    filterTier: 'all' | DifficultyTier | 'missed',
    elapsedSeconds: number,
  ) => {
    if (!user || !activeExam) return;
    try {
      const savedAttempt = await recordTestAttempt({
        uid: user.uid,
        exam: activeExam,
        filterTier,
        result,
        elapsedSeconds,
      });
      setAttempts((prev) => [savedAttempt, ...prev]);
      if (filterTier === 'all') {
        setExams((prev) =>
          prev.map((e) =>
            e.id === activeExam.id
              ? {
                  ...e,
                  lastScorePercentage: result.percentage,
                  lastPracticedAt: savedAttempt.completedAt,
                  lastPractice: result,
                }
              : e,
          ),
        );
      }
      showToast(`Score saved: ${Math.round(result.percentage)}%`);
    } catch {
      showToast('Could not save score to Firebase right now.');
    }
  };

  const handleDeleteExam = async (examId: string) => {
    try {
      await deleteExamFromFirestore(examId);
      setExams((prev) => prev.filter((e) => e.id !== examId));
      if (activeExamId === examId) {
        setActiveExamId(null);
        if (activeView === 'paper' || activeView === 'practice') {
          setActiveView('library');
        }
      }
      showToast('Exam removed from library.');
    } catch {
      showToast('Could not delete exam right now.');
    }
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    try {
      await deleteTestAttempt(attemptId);
      setAttempts((prev) => prev.filter((a) => a.id !== attemptId));
      showToast('Attempt removed.');
    } catch {
      showToast('Could not delete attempt right now.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#C4BDD6]">
          <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
          Starting EDWARDS ESCALE…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthGateView
          onAuthenticated={() => {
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
        <OfflineIndicator />
      </>
    );
  }

  if (!profileLoaded) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#C4BDD6]">
          <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
          Loading your study workspace…
        </div>
      </div>
    );
  }

  if (profile?.status === 'suspended') {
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
            <h1 className="font-display text-2xl font-semibold text-white">Account Suspended</h1>
            <p className="text-sm text-[#C4BDD6] leading-relaxed">
              Your EDWARDS ESCALE account ({user.email}) has been temporarily suspended by the administrator.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="btn-violet inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 text-sm font-semibold rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  if (profile?.requireKeyOnOpen && profile.accessKeyHash && !isUnlocked) {
    return (
      <>
        <AccessKeyLockScreen
          email={profile.email || user.email || ''}
          expectedHash={profile.accessKeyHash}
          uid={user.uid}
          hint={profile.accessKeyHint}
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
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen obsidian-canvas flex flex-col">
      <Header
        activeView={activeView}
        onNavigate={(view) => {
          setActiveView(view);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        hasActiveExam={Boolean(activeExam)}
        onStartUpload={handleStartUpload}
        isAdmin={false}
      />

      <main className="flex-1">
        {activeView === 'generate' && (
          <GenerateView
            config={config}
            onConfigChange={setConfig}
            selectedFile={selectedFile}
            onFileSelect={setSelectedFile}
            onGenerate={handleGenerateExam}
            isGenerating={isGenerating}
            generationStage={generationStage}
            error={genError}
            onDismissError={() => setGenError(null)}
            triggerFilePickerSignal={triggerFilePickerSignal}
            recentCount={exams.length}
            onOpenLibrary={() => setActiveView('library')}
          />
        )}

        {activeView === 'paper' && activeExam && (
          <ExamPaperView
            exam={activeExam}
            onStartPractice={(filterTier = 'all') => {
              setPracticeTier(filterTier);
              setActiveView('practice');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onUpdateQuestionDiagram={handleUpdateQuestionDiagram}
            onToast={showToast}
          />
        )}

        {activeView === 'practice' && activeExam && (
          <PracticeView
            exam={activeExam}
            initialFilter={practiceTier}
            onSaveResult={handleSavePracticeResult}
            onUpdateQuestionDiagram={handleUpdateQuestionDiagram}
            onBackToPaper={() => setActiveView('paper')}
          />
        )}

        {activeView === 'dashboard' && (
          <DashboardView
            profile={profile}
            exams={exams}
            attempts={attempts}
            onProfileUpdated={setProfile}
            onStartExam={(exam, targetView) => {
              setActiveExamId(exam.id);
              setActiveView(targetView);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onDeleteAttempt={handleDeleteAttempt}
            onSignOut={handleSignOut}
            onGoGenerate={() => setActiveView('generate')}
            onToast={showToast}
          />
        )}

        {activeView === 'library' && (
          <LibraryView
            exams={exams}
            activeExamId={activeExamId}
            onOpenExam={(exam, targetView) => {
              setActiveExamId(exam.id);
              setActiveView(targetView);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onDeleteExam={handleDeleteExam}
            onNewExam={() => setActiveView('generate')}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-[#1A1530] border border-violet-400/35 text-violet-100 text-xs font-medium shadow-[0_12px_30px_rgba(124,58,237,0.35)]"
        >
          {toast}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function StudentApp() {
  return (
    <ErrorBoundary>
      <StudentWorkspace />
      <PWAInstallBanner variant="student" />
    </ErrorBoundary>
  );
}
