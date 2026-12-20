import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { Header } from './components/Header';
import { GenerateView } from './components/GenerateView';
import { ExamPaperView } from './components/ExamPaperView';
import { PracticeView } from './components/PracticeView';
import { DashboardView } from './components/DashboardView';
import { LibraryView } from './components/LibraryView';
import { AuthGateView } from './components/AuthGateView';
import { AccessKeyLockScreen } from './components/AccessKeyLockScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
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

const UNLOCK_SESSION_KEY = 'edwards_escale_unlocked_uid';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read the PDF file.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read the selected PDF file.'));
    reader.readAsDataURL(file);
  });
}

function EdwardsEscaleApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [loadingUserData, setLoadingUserData] = useState(false);
  const [showKeyBannerDismiss, setShowKeyBannerDismiss] = useState(false);

  const [library, setLibrary] = useState<GeneratedExam[]>([]);
  const [attempts, setAttempts] = useState<TestAttemptRecord[]>([]);
  const [activeExam, setActiveExam] = useState<GeneratedExam | null>(null);
  const [activeView, setActiveView] = useState<AppView>('generate');
  const [practiceFilter, setPracticeFilter] = useState<'all' | DifficultyTier>('all');

  const [config, setConfig] = useState<ExamConfig>(DEFAULT_CONFIG);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStage, setGenerationStage] = useState('');
  const [genError, setGenError] = useState<string | null>(null);
  const [filePickerSignal, setFilePickerSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (message: string) => {
    setToast(message);
  };

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Auth readiness listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setProfile(null);
        setLibrary([]);
        setAttempts([]);
        setActiveExam(null);
        setIsUnlocked(false);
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

  // Load user's Firestore profile, exams, and test history once authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    const loadData = async () => {
      setLoadingUserData(true);
      try {
        const [loadedProfile, loadedExams, loadedAttempts] = await Promise.all([
          fetchUserProfile(user.uid),
          fetchUserExams(user.uid),
          fetchUserAttempts(user.uid),
        ]);
        if (cancelled) return;
        setProfile(loadedProfile);
        setLibrary(loadedExams);
        setAttempts(loadedAttempts);
        setActiveExam((curr) => {
          if (curr && loadedExams.some((e) => e.id === curr.id)) return curr;
          return loadedExams[0] ?? null;
        });

        // Respect optional personal access key lock on fresh tab open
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
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load user workspace data:', err);
          showToast('Could not load saved exams from Firebase right now.');
          setIsUnlocked(true);
        }
      } finally {
        if (!cancelled) setLoadingUserData(false);
      }
    };

    loadData();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, showKeyBannerDismiss]);

  const navigateTo = (view: AppView) => {
    if ((view === 'paper' || view === 'practice') && !activeExam) return;
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartUpload = () => {
    setActiveView('generate');
    setFilePickerSignal((s) => s + 1);
  };

  const handleUnlock = () => {
    if (user) {
      try {
        sessionStorage.setItem(UNLOCK_SESSION_KEY, user.uid);
      } catch {
        // ignore
      }
    }
    setIsUnlocked(true);
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      showToast('Signed out.');
    } catch {
      showToast('Unable to sign out right now.');
    }
  };

  const handleGenerate = async () => {
    if (!selectedFile || isGenerating || !user) return;
    setGenError(null);
    setIsGenerating(true);
    setGenerationStage('Reading course PDF…');

    const stageTimer = window.setTimeout(() => {
      setGenerationStage('Drafting Easy, Medium & Hard questions…');
    }, 3500);
    const stageTimer2 = window.setTimeout(() => {
      setGenerationStage(
        config.includeDiagrams
          ? 'Drawing diagrams, answer keys & rubrics…'
          : 'Building answer keys & grading rubrics…',
      );
    }, 12000);

    try {
      const pdfBase64 = await readFileAsBase64(selectedFile);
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

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Failed to generate exam questions. Please try again.');
      }

      const generatedExam: GeneratedExam = data.exam;
      const savedExam = await saveExamToFirestore(user.uid, generatedExam);

      setLibrary((prev) => [savedExam, ...prev.filter((e) => e.id !== savedExam.id)]);
      setActiveExam(savedExam);
      setPracticeFilter('all');
      setActiveView('paper');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast(`Saved ${savedExam.questions.length} tiered questions to your account.`);
    } catch (err) {
      setGenError(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred while generating the exam.',
      );
    } finally {
      window.clearTimeout(stageTimer);
      window.clearTimeout(stageTimer2);
      setIsGenerating(false);
      setGenerationStage('');
    }
  };

  const handleSavePracticeResult = async (
    result: PracticeResult,
    filterTier: 'all' | DifficultyTier | 'missed',
    elapsedSeconds: number,
  ) => {
    if (!activeExam || !user) return;
    try {
      const recorded = await recordTestAttempt({
        uid: user.uid,
        exam: activeExam,
        filterTier,
        result,
        elapsedSeconds,
      });
      setAttempts((prev) => [recorded, ...prev]);
      if (filterTier === 'all') {
        const updatedExam: GeneratedExam = {
          ...activeExam,
          lastScorePercentage: result.percentage,
          lastPracticedAt: recorded.completedAt,
          lastPractice: result,
        };
        setActiveExam(updatedExam);
        setLibrary((prev) => prev.map((e) => (e.id === updatedExam.id ? updatedExam : e)));
      }
      showToast(`Score (${result.percentage}%) saved to your Dashboard.`);
    } catch (err) {
      console.error('Failed to record attempt:', err);
      showToast('Score could not be saved to Firebase right now.');
    }
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    try {
      await deleteTestAttempt(attemptId);
      setAttempts((prev) => prev.filter((a) => a.id !== attemptId));
      showToast('Removed test attempt.');
    } catch {
      showToast('Could not delete test attempt.');
    }
  };

  const handleOpenExam = (exam: GeneratedExam, targetView: 'paper' | 'practice') => {
    setActiveExam(exam);
    setPracticeFilter('all');
    setActiveView(targetView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteExam = async (examId: string) => {
    try {
      await deleteExamFromFirestore(examId);
      setLibrary((prev) => {
        const next = prev.filter((e) => e.id !== examId);
        if (activeExam?.id === examId) {
          setActiveExam(next[0] ?? null);
          if (next.length === 0 && (activeView === 'paper' || activeView === 'practice')) {
            setActiveView('library');
          }
        }
        return next;
      });
      showToast('Removed exam from your library.');
    } catch {
      showToast('Could not delete exam.');
    }
  };

  const handleUpdateQuestionDiagram = async (
    questionId: string,
    diagram: QuestionDiagram | null,
  ) => {
    if (!activeExam) return;
    const updatedQuestions = activeExam.questions.map((q) => {
      if (q.id !== questionId) return q;
      if (diagram) return { ...q, diagram };
      const { diagram: _removed, ...rest } = q;
      return rest;
    });
    const updatedExam: GeneratedExam = {
      ...activeExam,
      questions: updatedQuestions,
    };
    setActiveExam(updatedExam);
    setLibrary((prev) => prev.map((e) => (e.id === updatedExam.id ? updatedExam : e)));
    try {
      await updateExamQuestionsInFirestore(updatedExam.id, updatedQuestions);
    } catch (err) {
      console.error('Failed to persist diagram update:', err);
      showToast('Diagram updated locally, but cloud sync failed.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#C4BDD6]">
          <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
          Loading EDWARDS ESCALE…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGateView
        onAuthenticated={() => {
          setShowKeyBannerDismiss((v) => !v);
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

  if (loadingUserData && !profile) {
    return (
      <div className="min-h-screen obsidian-canvas flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#C4BDD6]">
          <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
          Loading your exams and scores…
        </div>
      </div>
    );
  }

  if (profile?.requireKeyOnOpen && profile.accessKeyHash && !isUnlocked) {
    return (
      <AccessKeyLockScreen
        email={profile.email || user.email || ''}
        expectedHash={profile.accessKeyHash}
        uid={user.uid}
        hint={profile.accessKeyHint}
        onUnlock={handleUnlock}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col obsidian-canvas text-[#F5F3FF] print:bg-white print:text-slate-900">
      <Header
        activeView={activeView}
        onNavigate={navigateTo}
        hasActiveExam={Boolean(activeExam)}
        onStartUpload={handleStartUpload}
      />

      <main className="flex-1">
        {activeView === 'generate' && (
          <GenerateView
            config={config}
            onConfigChange={setConfig}
            selectedFile={selectedFile}
            onFileSelect={setSelectedFile}
            onGenerate={handleGenerate}
            isGenerating={isGenerating}
            generationStage={generationStage}
            error={genError}
            onDismissError={() => setGenError(null)}
            triggerFilePickerSignal={filePickerSignal}
            recentCount={library.length}
            onOpenLibrary={() => navigateTo('library')}
          />
        )}

        {activeView === 'paper' && activeExam && (
          <ExamPaperView
            exam={activeExam}
            onStartPractice={(filter) => {
              setPracticeFilter(filter ?? 'all');
              navigateTo('practice');
            }}
            onUpdateQuestionDiagram={handleUpdateQuestionDiagram}
            onToast={showToast}
          />
        )}

        {activeView === 'practice' && activeExam && (
          <PracticeView
            exam={activeExam}
            initialFilter={practiceFilter}
            onSaveResult={handleSavePracticeResult}
            onUpdateQuestionDiagram={handleUpdateQuestionDiagram}
            onBackToPaper={() => navigateTo('paper')}
          />
        )}

        {activeView === 'dashboard' && (
          <DashboardView
            profile={profile}
            exams={library}
            attempts={attempts}
            onProfileUpdated={setProfile}
            onStartExam={handleOpenExam}
            onDeleteAttempt={handleDeleteAttempt}
            onSignOut={handleSignOut}
            onGoGenerate={() => navigateTo('generate')}
            onToast={showToast}
          />
        )}

        {activeView === 'library' && (
          <LibraryView
            exams={library}
            activeExamId={activeExam?.id ?? null}
            onOpenExam={handleOpenExam}
            onDeleteExam={handleDeleteExam}
            onNewExam={() => navigateTo('generate')}
          />
        )}
      </main>

      <footer className="border-t border-violet-300/12 py-5 px-4 sm:px-6 lg:px-8 print:hidden">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#948BB0]">
          <span>EDWARDS ESCALE · Tiered exams with built-in AI tutoring</span>
          <span>PDFs are processed only to generate questions and are never retained on the server.</span>
        </div>
      </footer>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-[#1A1530] border border-violet-400/35 text-violet-100 text-xs font-medium shadow-[0_12px_30px_rgba(124,58,237,0.35)] print:hidden"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <EdwardsEscaleApp />
    </ErrorBoundary>
  );
}
