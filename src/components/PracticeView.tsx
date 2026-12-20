import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Keyboard,
  Loader2,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AnswerEvaluation,
  DifficultyTier,
  ExamQuestion,
  GeneratedExam,
  PracticeResult,
  QuestionDiagram as QuestionDiagramData,
} from '../types/exam';
import { difficultyLabel, formatFileSize, questionTypeLabel } from '../utils/export';
import { AnswerExplainer } from './AnswerExplainer';
import { MathText } from './MathText';
import { QuestionDiagram } from './QuestionDiagram';

interface PracticeViewProps {
  exam: GeneratedExam;
  initialFilter?: 'all' | DifficultyTier;
  onSaveResult: (
    result: PracticeResult,
    filterTier: 'all' | DifficultyTier | 'missed',
    elapsedSeconds: number,
  ) => void;
  onUpdateQuestionDiagram?: (
    questionId: string,
    diagram: QuestionDiagramData | null,
  ) => Promise<void>;
  onBackToPaper: () => void;
}

interface AnswerFileAttachment {
  fileName: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
  sizeBytes: number;
  base64: string;
  dataUrl: string;
}

interface QuestionAttempt {
  selectedOption?: string;
  textAnswer?: string;
  answerFile?: AnswerFileAttachment;
  answerMode?: 'type' | 'upload';
  submitted: boolean;
  earnedPoints: number;
  isCorrect: boolean;
  wasUnanswered?: boolean;
  evaluation?: AnswerEvaluation;
  selfCheckedRubric?: number[];
}

const MAX_ANSWER_UPLOAD_BYTES = 8 * 1024 * 1024;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function readFileAsDataUrl(file: File): Promise<{ base64: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read the selected file.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve({
        dataUrl: reader.result,
        base64: commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read the text file.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read the text file.'));
    reader.readAsText(file);
  });
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PracticeView({
  exam,
  initialFilter = 'all',
  onSaveResult,
  onUpdateQuestionDiagram,
  onBackToPaper,
}: PracticeViewProps) {
  const [tierFilter, setTierFilter] = useState<'all' | DifficultyTier | 'missed'>(initialFilter);
  const [missedIdsOverride, setMissedIdsOverride] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [attempts, setAttempts] = useState<Record<string, QuestionAttempt>>({});
  const [isFinished, setIsFinished] = useState(false);

  const [timerRunning, setTimerRunning] = useState(true);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [isGradingOne, setIsGradingOne] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [finishProgress, setFinishProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [showModelFallback, setShowModelFallback] = useState(false);
  const [showCorrectList, setShowCorrectList] = useState(false);
  const [diagramBusyId, setDiagramBusyId] = useState<string | null>(null);
  const [isDraggingAnswer, setIsDraggingAnswer] = useState(false);
  const [previewAnswerImage, setPreviewAnswerImage] = useState<{
    dataUrl: string;
    fileName: string;
  } | null>(null);
  const answerFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleGenerateDiagram = async (q: ExamQuestion) => {
    if (diagramBusyId || !onUpdateQuestionDiagram) return;
    setDiagramBusyId(q.id);
    try {
      const res = await fetch('/api/generate-diagram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q.prompt,
          topic: q.topic,
          difficulty: q.difficulty,
          diagramCaption: q.diagram?.caption,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate diagram right now.');
      }
      await onUpdateQuestionDiagram(q.id, data.diagram);
    } catch (err) {
      setGradeError(err instanceof Error ? err.message : 'Unable to generate diagram.');
    } finally {
      setDiagramBusyId(null);
    }
  };

  const activeQuestions = useMemo<ExamQuestion[]>(() => {
    if (tierFilter === 'missed') {
      const set = new Set(missedIdsOverride);
      return exam.questions.filter((q) => set.has(q.id));
    }
    if (tierFilter === 'all') return exam.questions;
    return exam.questions.filter((q) => q.difficulty === tierFilter);
  }, [exam.questions, tierFilter, missedIdsOverride]);

  const currentQuestion = activeQuestions[currentIndex];
  const currentAttempt = currentQuestion ? attempts[currentQuestion.id] : undefined;

  useEffect(() => {
    setCurrentIndex(0);
    setGradeError(null);
    setShowModelFallback(false);
  }, [exam.id, tierFilter]);

  useEffect(() => {
    if (!timerRunning || isFinished || isFinishing) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, isFinished, isFinishing]);

  const selectMcqOption = useCallback(
    (q: ExamQuestion, option: string) => {
      if (attempts[q.id]?.submitted || isFinishing) return;
      setAttempts((prev) => ({
        ...prev,
        [q.id]: {
          ...prev[q.id],
          selectedOption: option,
          submitted: false,
          earnedPoints: 0,
          isCorrect: false,
        },
      }));
    },
    [attempts, isFinishing],
  );

  const checkSingleMcq = useCallback(
    (q: ExamQuestion) => {
      const chosen = attempts[q.id]?.selectedOption;
      if (!chosen) return;
      const isCorrect = chosen.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
      setAttempts((prev) => ({
        ...prev,
        [q.id]: {
          ...prev[q.id],
          selectedOption: chosen,
          submitted: true,
          earnedPoints: isCorrect ? q.points : 0,
          isCorrect,
          wasUnanswered: false,
        },
      }));
    },
    [attempts],
  );

  const attachAnswerFile = async (q: ExamQuestion, file: File | undefined | null) => {
    if (!file || isFinishing) return;
    setGradeError(null);

    if (file.size === 0) {
      setGradeError('The selected file appears to be empty.');
      return;
    }
    if (file.size > MAX_ANSWER_UPLOAD_BYTES) {
      setGradeError('Uploaded answer file exceeds the 8 MB limit. Please upload a smaller image, PDF, or text file.');
      return;
    }

    const lowerName = file.name.toLowerCase();
    const isText =
      file.type === 'text/plain' ||
      file.type === 'text/markdown' ||
      /\.(txt|md)$/i.test(lowerName);

    if (isText) {
      try {
        const textContent = (await readFileAsText(file)).trim().slice(0, 4000);
        if (!textContent) {
          setGradeError('This text file has no readable answer inside it.');
          return;
        }
        setAttempts((prev) => ({
          ...prev,
          [q.id]: {
            ...prev[q.id],
            textAnswer: textContent,
            answerFile: undefined,
            answerMode: 'type',
            submitted: false,
            earnedPoints: 0,
            isCorrect: false,
            evaluation: undefined,
          },
        }));
      } catch (err) {
        setGradeError(err instanceof Error ? err.message : 'Unable to read text file.');
      }
      return;
    }

    let resolvedMime: AnswerFileAttachment['mimeType'] | null = null;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(lowerName)) {
      resolvedMime = 'application/pdf';
    } else if (file.type === 'image/png' || /\.png$/i.test(lowerName)) {
      resolvedMime = 'image/png';
    } else if (file.type === 'image/jpeg' || /\.(jpg|jpeg)$/i.test(lowerName)) {
      resolvedMime = 'image/jpeg';
    } else if (file.type === 'image/webp' || /\.webp$/i.test(lowerName)) {
      resolvedMime = 'image/webp';
    }

    if (!resolvedMime) {
      setGradeError(
        'Unsupported file format. Please upload a photo/scan (JPG, PNG, WebP), PDF, or text file (.txt, .md).',
      );
      return;
    }

    try {
      const { base64, dataUrl } = await readFileAsDataUrl(file);
      setAttempts((prev) => ({
        ...prev,
        [q.id]: {
          ...prev[q.id],
          answerMode: 'upload',
          answerFile: {
            fileName: file.name,
            mimeType: resolvedMime,
            sizeBytes: file.size,
            base64,
            dataUrl,
          },
          submitted: false,
          earnedPoints: 0,
          isCorrect: false,
          evaluation: undefined,
        },
      }));
    } catch (err) {
      setGradeError(err instanceof Error ? err.message : 'Could not attach this file.');
    }
  };

  const removeAnswerFile = (q: ExamQuestion) => {
    setAttempts((prev) => ({
      ...prev,
      [q.id]: {
        ...prev[q.id],
        answerFile: undefined,
        submitted: false,
        earnedPoints: 0,
        isCorrect: false,
        evaluation: undefined,
      },
    }));
  };

  const gradeSingleConstructed = async (q: ExamQuestion) => {
    const text = (attempts[q.id]?.textAnswer ?? '').trim();
    const attached = attempts[q.id]?.answerFile;
    if (!text && !attached) {
      setGradeError('Please type your answer or upload an answer file before checking with the rubric.');
      return;
    }
    setIsGradingOne(true);
    setGradeError(null);

    try {
      const res = await fetch('/api/grade-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q.prompt,
          difficulty: q.difficulty,
          maxPoints: q.points,
          modelAnswer: q.correctAnswer,
          rubric: q.rubric,
          studentAnswer: text,
          answerFile: attached
            ? {
                base64: attached.base64,
                mimeType: attached.mimeType,
                fileName: attached.fileName,
              }
            : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not evaluate your answer right now.');
      }
      const evaluation: AnswerEvaluation = data.evaluation;
      setAttempts((prev) => ({
        ...prev,
        [q.id]: {
          ...prev[q.id],
          textAnswer: text,
          submitted: true,
          earnedPoints: evaluation.score,
          isCorrect: evaluation.verdict === 'full',
          wasUnanswered: false,
          evaluation,
        },
      }));
    } catch (err) {
      setGradeError(
        err instanceof Error
          ? err.message
          : 'Unable to grade answer. Try revealing the rubric instead.',
      );
      setShowModelFallback(true);
    } finally {
      setIsGradingOne(false);
    }
  };

  const toggleRubricCriterion = (q: ExamQuestion, idx: number) => {
    const existing = attempts[q.id]?.selfCheckedRubric ?? [];
    const nextChecked = existing.includes(idx)
      ? existing.filter((i) => i !== idx)
      : [...existing, idx];
    const totalCriteria = Math.max(1, q.rubric.length);
    const ratio = nextChecked.length / totalCriteria;
    const earned = Math.round(ratio * q.points * 2) / 2;

    setAttempts((prev) => ({
      ...prev,
      [q.id]: {
        ...prev[q.id],
        submitted: true,
        selfCheckedRubric: nextChecked,
        earnedPoints: earned,
        isCorrect: ratio >= 0.85,
        wasUnanswered: false,
      },
    }));
  };

  /**
   * Batch grades EVERY question in the active session when the user clicks "Finish & Grade",
   * saves the attempt to Firebase, and transitions to the full Errors & Actual Answers report.
   */
  const handleFinishAndGrade = async () => {
    if (isFinishing) return;
    setIsFinishing(true);
    setGradeError(null);
    setTimerRunning(false);

    const updatedAttempts: Record<string, QuestionAttempt> = { ...attempts };

    // Collect constructed-response questions that have typed text or an uploaded file and haven't been graded yet
    const toGradeViaAi = activeQuestions.filter((q) => {
      if (q.type === 'mcq') return false;
      const a = updatedAttempts[q.id];
      const hasWork = Boolean((a?.textAnswer ?? '').trim()) || Boolean(a?.answerFile);
      return hasWork && !a?.evaluation && !a?.submitted;
    });

    setFinishProgress({ done: 0, total: toGradeViaAi.length });

    // Grade all MCQs immediately
    for (const q of activeQuestions) {
      if (q.type === 'mcq') {
        const a = updatedAttempts[q.id];
        const chosen = (a?.selectedOption ?? '').trim();
        if (!chosen) {
          updatedAttempts[q.id] = {
            submitted: true,
            earnedPoints: 0,
            isCorrect: false,
            wasUnanswered: true,
          };
        } else {
          const isCorrect = chosen.toLowerCase() === q.correctAnswer.trim().toLowerCase();
          updatedAttempts[q.id] = {
            ...a,
            selectedOption: chosen,
            submitted: true,
            earnedPoints: isCorrect ? q.points : 0,
            isCorrect,
            wasUnanswered: false,
          };
        }
      } else {
        const a = updatedAttempts[q.id];
        const written = (a?.textAnswer ?? '').trim();
        const hasFile = Boolean(a?.answerFile);
        if (!written && !hasFile && !a?.submitted) {
          updatedAttempts[q.id] = {
            textAnswer: '',
            submitted: true,
            earnedPoints: 0,
            isCorrect: false,
            wasUnanswered: true,
          };
        }
      }
    }

    // Batch-grade typed and uploaded theoretical answers against the rubric
    let completedAiCount = 0;
    await Promise.all(
      toGradeViaAi.map(async (q) => {
        const text = (updatedAttempts[q.id]?.textAnswer ?? '').trim();
        const attached = updatedAttempts[q.id]?.answerFile;
        try {
          const res = await fetch('/api/grade-answer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: q.prompt,
              difficulty: q.difficulty,
              maxPoints: q.points,
              modelAnswer: q.correctAnswer,
              rubric: q.rubric,
              studentAnswer: text,
              answerFile: attached
                ? {
                    base64: attached.base64,
                    mimeType: attached.mimeType,
                    fileName: attached.fileName,
                  }
                : undefined,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error || 'Could not grade response');
          }
          const evaluation: AnswerEvaluation = data.evaluation;
          updatedAttempts[q.id] = {
            ...updatedAttempts[q.id],
            textAnswer: text,
            submitted: true,
            earnedPoints: evaluation.score,
            isCorrect: evaluation.verdict === 'full',
            wasUnanswered: false,
            evaluation,
          };
        } catch {
          // Mark as needing review so the actual model answer & rubric are still shown
          updatedAttempts[q.id] = {
            ...updatedAttempts[q.id],
            textAnswer: text,
            submitted: true,
            earnedPoints: 0,
            isCorrect: false,
            wasUnanswered: false,
            evaluation: {
              score: 0,
              maxPoints: q.points,
              verdict: 'needs_review',
              feedback:
                'Automatic grading was unavailable for this response. Compare your answer directly against the actual model answer and rubric below.',
              strengths: [],
              missingPoints: [],
            },
          };
        } finally {
          completedAiCount += 1;
          setFinishProgress({ done: completedAiCount, total: toGradeViaAi.length });
        }
      }),
    );

    setAttempts(updatedAttempts);

    // Tally final score breakdown
    const byTier = {
      easy: { earned: 0, total: 0, count: 0, correct: 0 },
      medium: { earned: 0, total: 0, count: 0, correct: 0 },
      hard: { earned: 0, total: 0, count: 0, correct: 0 },
    };
    const missedIds: string[] = [];
    let earnedPoints = 0;
    let totalPoints = 0;

    for (const q of activeQuestions) {
      const a = updatedAttempts[q.id];
      const earned = a?.earnedPoints ?? 0;
      earnedPoints += earned;
      totalPoints += q.points;
      byTier[q.difficulty].earned += earned;
      byTier[q.difficulty].total += q.points;
      byTier[q.difficulty].count += 1;
      if (a?.isCorrect) {
        byTier[q.difficulty].correct += 1;
      } else {
        missedIds.push(q.id);
      }
    }

    const percentage = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
    const result: PracticeResult = {
      completedAt: new Date().toISOString(),
      earnedPoints: Math.round(earnedPoints * 10) / 10,
      totalPoints,
      percentage,
      byTier,
      missedIds,
    };

    onSaveResult(result, tierFilter, elapsedSeconds);
    setMissedIdsOverride(missedIds);
    setIsFinishing(false);
    setFinishProgress(null);
    setIsFinished(true);
    setShowCorrectList(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRestart = (nextFilter: 'all' | DifficultyTier | 'missed') => {
    setAttempts({});
    setTierFilter(nextFilter);
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setTimerRunning(true);
    setIsFinished(false);
    setGradeError(null);
    setShowModelFallback(false);
    setShowCorrectList(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const answeredCount = activeQuestions.filter((q) => {
    const a = attempts[q.id];
    if (q.type === 'mcq') return Boolean(a?.selectedOption);
    return Boolean((a?.textAnswer ?? '').trim()) || Boolean(a?.answerFile) || Boolean(a?.submitted);
  }).length;

  // Live running score counter (updates immediately as each answer is submitted/checked)
  const liveScore = useMemo(() => {
    let correct = 0;
    let partial = 0;
    let wrong = 0;
    let earnedPoints = 0;
    let possiblePoints = 0;

    for (const q of activeQuestions) {
      possiblePoints += q.points;
      const a = attempts[q.id];
      if (!a?.submitted) continue;
      earnedPoints += a.earnedPoints;
      if (a.isCorrect) {
        correct += 1;
      } else if (a.earnedPoints > 0) {
        partial += 1;
      } else {
        wrong += 1;
      }
    }

    const gradedCount = correct + partial + wrong;
    const roundedEarned = Math.round(earnedPoints * 10) / 10;
    const pct = possiblePoints > 0 ? Math.round((earnedPoints / possiblePoints) * 100) : 0;

    return { correct, partial, wrong, gradedCount, earnedPoints: roundedEarned, possiblePoints, pct };
  }, [activeQuestions, attempts]);

  useEffect(() => {
    if (isFinished || isFinishing || !currentQuestion || currentQuestion.type !== 'mcq') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const key = e.key.toLowerCase();
      const idx = ['1', '2', '3', '4'].indexOf(key);
      const letterIdx = ['a', 'b', 'c', 'd'].indexOf(key);
      const pick = idx >= 0 ? idx : letterIdx;
      if (
        pick >= 0 &&
        pick < currentQuestion.options.length &&
        !attempts[currentQuestion.id]?.submitted
      ) {
        selectMcqOption(currentQuestion, currentQuestion.options[pick]);
      } else if (key === 'enter') {
        if (currentIndex + 1 < activeQuestions.length) {
          e.preventDefault();
          setCurrentIndex((i) => i + 1);
          setGradeError(null);
          setShowModelFallback(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (activeQuestions.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h2 className="font-display text-2xl font-semibold text-white mb-2">
          No questions in this section
        </h2>
        <p className="text-sm text-[#A9A0C4] mb-6">
          Switch back to all tiers to practice the complete exam.
        </p>
        <button
          type="button"
          onClick={() => handleRestart('all')}
          className="btn-violet px-4 py-2 text-sm font-medium rounded-md cursor-pointer"
        >
          Practice All Questions
        </button>
      </div>
    );
  }

  // Batch grading transition overlay screen
  if (isFinishing) {
    const pct =
      finishProgress && finishProgress.total > 0
        ? Math.round((finishProgress.done / finishProgress.total) * 100)
        : 100;
    return (
      <div className="max-w-xl mx-auto px-4 py-24 section-enter">
        <div className="surface-panel rounded-2xl p-10 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-violet-500/20 border border-violet-400/35 text-violet-300 flex items-center justify-center mx-auto">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white mb-2">
              Grading your exam…
            </h1>
            <p className="text-sm text-[#C4BDD6]">
              {finishProgress && finishProgress.total > 0
                ? `Evaluating written response ${Math.min(finishProgress.done + 1, finishProgress.total)} of ${finishProgress.total} and compiling actual answers.`
                : 'Scoring your selections and building your error report.'}
            </p>
          </div>
          <div className="h-2 w-full rounded-full bg-[#0C0A14] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-500 via-purple-400 to-fuchsia-400 rounded-full transition-all duration-300"
              style={{ width: `${Math.max(15, pct)}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Full Graded Report & Error Correction View
  if (isFinished) {
    const byTier = {
      easy: { earned: 0, total: 0, count: 0, correct: 0 },
      medium: { earned: 0, total: 0, count: 0, correct: 0 },
      hard: { earned: 0, total: 0, count: 0, correct: 0 },
    };
    let earnedTotal = 0;
    let maxTotal = 0;
    let correctCount = 0;
    let partialCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;

    for (const q of activeQuestions) {
      const a = attempts[q.id];
      const earned = a?.earnedPoints ?? 0;
      earnedTotal += earned;
      maxTotal += q.points;
      byTier[q.difficulty].earned += earned;
      byTier[q.difficulty].total += q.points;
      byTier[q.difficulty].count += 1;
      if (a?.isCorrect) {
        byTier[q.difficulty].correct += 1;
        correctCount += 1;
      } else if (a?.wasUnanswered) {
        unansweredCount += 1;
      } else if (earned > 0) {
        partialCount += 1;
      } else {
        wrongCount += 1;
      }
    }

    const overallPct = maxTotal > 0 ? Math.round((earnedTotal / maxTotal) * 100) : 0;
    const errorQuestions = activeQuestions.filter((q) => !attempts[q.id]?.isCorrect);
    const correctQuestions = activeQuestions.filter((q) => attempts[q.id]?.isCorrect);

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8 section-enter">
        {/* Summary Card */}
        <div className="surface-panel rounded-2xl p-8 sm:p-10 space-y-7">
          <div>
            <p className="text-xs font-mono text-violet-300/85 mb-2">
              Graded exam report · {formatTimer(elapsedSeconds)} elapsed
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-white mb-2">
              {exam.examTitle}
            </h1>
            <div className="flex flex-wrap items-baseline gap-4 pt-2">
              <span className="font-mono text-5xl sm:text-6xl font-semibold display-purple-gradient tabular-nums">
                {overallPct}%
              </span>
              <span className="text-sm text-[#C4BDD6] font-mono tabular-nums">
                {Math.round(earnedTotal * 10) / 10} / {maxTotal} points earned
              </span>
            </div>
          </div>

          {/* Outcome Counts */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-5 border-t border-b border-violet-300/15">
            <div>
              <p className="text-xs text-emerald-300 font-medium mb-0.5">Correct</p>
              <p className="font-mono text-2xl font-semibold text-white tabular-nums">
                {correctCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-amber-300 font-medium mb-0.5">Partial Credit</p>
              <p className="font-mono text-2xl font-semibold text-white tabular-nums">
                {partialCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-rose-300 font-medium mb-0.5">Incorrect</p>
              <p className="font-mono text-2xl font-semibold text-white tabular-nums">
                {wrongCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#948BB0] font-medium mb-0.5">Unanswered</p>
              <p className="font-mono text-2xl font-semibold text-white tabular-nums">
                {unansweredCount}
              </p>
            </div>
          </div>

          {/* Tier-by-tier accuracy */}
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-white">Performance by Difficulty Tier</h2>
            {(['easy', 'medium', 'hard'] as DifficultyTier[]).map((tier) => {
              const info = byTier[tier];
              if (info.count === 0) return null;
              const pct = info.total > 0 ? Math.round((info.earned / info.total) * 100) : 0;
              const barColor =
                tier === 'easy'
                  ? 'bg-emerald-400'
                  : tier === 'medium'
                    ? 'bg-amber-400'
                    : 'bg-rose-400';
              const textColor =
                tier === 'easy'
                  ? 'text-emerald-300'
                  : tier === 'medium'
                    ? 'text-amber-300'
                    : 'text-rose-300';
              const statusLabel = pct >= 80 ? 'Strong' : pct >= 55 ? 'Solid' : 'Review needed';

              return (
                <div key={tier} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-semibold ${textColor}`}>
                      {difficultyLabel(tier)} · {statusLabel}
                    </span>
                    <span className="font-mono text-[#DDD6F3] tabular-nums">
                      {Math.round(info.earned * 10) / 10} / {info.total} pts ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#0C0A14] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Action Bar */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            {errorQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => handleRestart('missed')}
                className="btn-violet inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-md cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Retake Errors Only ({errorQuestions.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => handleRestart('all')}
              className="btn-ghost-dark inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-md cursor-pointer"
            >
              Retake Full Exam
            </button>
            <button
              type="button"
              onClick={onBackToPaper}
              className="px-4 py-2.5 text-sm font-medium text-[#A9A0C4] hover:text-white cursor-pointer"
            >
              Back to Exam Paper
            </button>
          </div>
        </div>

        {/* Detailed Errors & Actual Answers Section */}
        {errorQuestions.length > 0 ? (
          <section className="space-y-4">
            <div className="px-1">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                Errors &amp; Actual Answers ({errorQuestions.length})
              </h2>
              <p className="text-sm text-[#A9A0C4] mt-1">
                Review each mistake side-by-side with the correct solution, or ask the AI Tutor to explain any step.
              </p>
            </div>

            {errorQuestions.map((q) => {
              const a = attempts[q.id];
              const isPartial = !a?.wasUnanswered && (a?.earnedPoints ?? 0) > 0;
              const statusLabel = a?.wasUnanswered
                ? 'Unanswered'
                : isPartial
                  ? 'Partial Credit'
                  : 'Incorrect';
              const statusColor = a?.wasUnanswered
                ? 'text-[#C4BDD6]'
                : isPartial
                  ? 'text-amber-300'
                  : 'text-rose-300';

              return (
                <article
                  key={q.id}
                  className="surface-panel rounded-2xl p-6 sm:p-7 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-violet-300/12">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className={`font-semibold inline-flex items-center gap-1 ${statusColor}`}>
                        {a?.wasUnanswered ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : isPartial ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {statusLabel}
                      </span>
                      <span aria-hidden="true" className="text-violet-300/30">
                        ·
                      </span>
                      <span className="font-mono text-violet-200 tabular-nums">Q{q.order}</span>
                      <span aria-hidden="true" className="text-violet-300/30">
                        ·
                      </span>
                      <span className="text-[#C4BDD6]">{difficultyLabel(q.difficulty)}</span>
                      <span aria-hidden="true" className="text-violet-300/30">
                        ·
                      </span>
                      <span className="text-[#948BB0]">{q.topic}</span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-white tabular-nums">
                      {a?.earnedPoints ?? 0} / {q.points} pts
                    </span>
                  </div>

                  {/* Question Prompt */}
                  <p className="text-[15px] font-medium text-white leading-relaxed max-w-[72ch]">
                    <MathText text={q.prompt} />
                  </p>

                  {q.diagram && (
                    <QuestionDiagram questionOrder={q.order} diagram={q.diagram} compact />
                  )}

                  {/* Side-by-side: Your Answer vs Actual Answer */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-rose-500/8 border border-rose-400/25 space-y-2.5">
                      <p className="text-xs font-semibold text-rose-300">Your Answer</p>
                      {a?.wasUnanswered ? (
                        <p className="text-sm italic text-[#948BB0]">No answer provided</p>
                      ) : q.type === 'mcq' ? (
                        <p className="text-sm text-[#F5F3FF] leading-relaxed whitespace-pre-line">
                          <MathText text={a?.selectedOption ?? ''} />
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {a?.answerFile && (
                            <div className="rounded-lg overflow-hidden border border-violet-300/20 bg-[#0C0A14]">
                              {a.answerFile.mimeType.startsWith('image/') ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewAnswerImage({
                                      dataUrl: a.answerFile!.dataUrl,
                                      fileName: a.answerFile!.fileName,
                                    })
                                  }
                                  className="block w-full cursor-zoom-in text-left"
                                >
                                  <img
                                    src={a.answerFile.dataUrl}
                                    alt={`Uploaded answer: ${a.answerFile.fileName}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full max-h-44 object-contain bg-[#09080F]"
                                  />
                                  <span className="block px-3 py-1.5 text-[11px] text-[#C4BDD6] font-mono truncate border-t border-violet-300/12">
                                    Uploaded: {a.answerFile.fileName}
                                  </span>
                                </button>
                              ) : (
                                <div className="px-3 py-2 flex items-center gap-2 text-xs text-[#DDD6F3]">
                                  <FileText className="w-4 h-4 text-violet-300 shrink-0" />
                                  <span className="truncate font-mono">{a.answerFile.fileName}</span>
                                </div>
                              )}
                            </div>
                          )}
                          {a?.evaluation?.transcribedAnswer && (
                            <div className="text-xs text-[#DDD6F3] leading-relaxed bg-[#0C0A14]/70 border border-violet-300/12 rounded-lg p-2.5">
                              <span className="block text-[10px] uppercase tracking-wider text-violet-300 font-semibold mb-1">
                                Read from your uploaded work
                              </span>
                              <MathText text={a.evaluation.transcribedAnswer} />
                            </div>
                          )}
                          {(a?.textAnswer ?? '').trim() && (
                            <p className="text-sm text-[#F5F3FF] leading-relaxed whitespace-pre-line">
                              <MathText text={a?.textAnswer ?? ''} />
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/30 space-y-1.5">
                      <p className="text-xs font-semibold text-emerald-300">
                        Actual Correct Answer
                      </p>
                      <p className="text-sm text-emerald-50 leading-relaxed whitespace-pre-line">
                        <MathText text={q.correctAnswer} />
                      </p>
                    </div>
                  </div>

                  {/* Specific Errors / Feedback */}
                  <div className="p-4 rounded-xl bg-[#0D0B16] border border-violet-300/15 space-y-3 text-sm">
                    {a?.evaluation?.feedback && (
                      <div>
                        <p className="text-xs font-semibold text-amber-300 mb-1">Grader Feedback</p>
                        <p className="text-[#DDD6F3] text-xs leading-relaxed">
                          <MathText text={a.evaluation.feedback} />
                        </p>
                      </div>
                    )}

                    {a?.evaluation?.missingPoints && a.evaluation.missingPoints.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-rose-300 mb-1">
                          Errors / Missing Points Found
                        </p>
                        <ul className="space-y-1 text-xs text-[#C4BDD6]">
                          {a.evaluation.missingPoints.map((pt, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="font-mono text-rose-300 shrink-0">×</span>
                              <span>
                                <MathText text={pt} />
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {q.explanation && (
                      <div className={a?.evaluation?.feedback ? 'pt-3 border-t border-violet-300/12' : ''}>
                        <p className="text-xs font-semibold text-violet-300 mb-1">
                          Why This Is the Actual Answer
                        </p>
                        <p className="text-[#C4BDD6] text-xs leading-relaxed">
                          <MathText text={q.explanation} />
                        </p>
                      </div>
                    )}

                    <p className="text-[11px] text-[#948BB0]">Source: {q.sourceHint}</p>
                  </div>

                  {/* Embedded AI Answer Tutor for deeper step-by-step help */}
                  <AnswerExplainer question={q} />
                </article>
              );
            })}
          </section>
        ) : (
          <div className="surface-panel rounded-2xl p-8 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-300 mx-auto" />
            <h2 className="font-display text-2xl font-semibold text-white">
              Perfect score — zero errors!
            </h2>
            <p className="text-sm text-[#C4BDD6]">
              Every question in this session earned full credit.
            </p>
          </div>
        )}

        {/* Collapsible Correct Questions List */}
        {correctQuestions.length > 0 && (
          <section className="surface-panel rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowCorrectList((v) => !v)}
              className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-violet-600/8 transition-colors cursor-pointer"
            >
              <span className="text-sm font-semibold text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                Questions You Got Right ({correctQuestions.length})
              </span>
              {showCorrectList ? (
                <ChevronUp className="w-4 h-4 text-[#A9A0C4]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#A9A0C4]" />
              )}
            </button>
            {showCorrectList && (
              <div className="px-6 pb-6 divide-y divide-violet-300/10 border-t border-violet-300/12">
                {correctQuestions.map((q) => (
                  <div key={q.id} className="py-4 space-y-1.5">
                    <p className="text-xs font-mono text-[#948BB0] tabular-nums">
                      Q{q.order} · {difficultyLabel(q.difficulty)} · {q.points}/{q.points} pts
                    </p>
                    <p className="text-sm text-white">
                      <MathText text={q.prompt} />
                    </p>
                    <p className="text-xs text-emerald-200/90">
                      <MathText text={q.correctAnswer} />
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  const tierColor =
    currentQuestion.difficulty === 'easy'
      ? 'text-emerald-300'
      : currentQuestion.difficulty === 'medium'
        ? 'text-amber-300'
        : 'text-rose-300';
  const isLastQuestion = currentIndex + 1 === activeQuestions.length;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 section-enter">
      {/* Top Practice Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <button
          type="button"
          onClick={onBackToPaper}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#B4ABCE] hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Exam Paper
        </button>

        <div className="flex items-center gap-4">
          <div className="inline-flex items-center gap-1.5 text-sm font-mono tabular-nums text-violet-200">
            <Clock className="w-4 h-4 text-violet-400" />
            <span>{formatTimer(elapsedSeconds)}</span>
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              aria-label={timerRunning ? 'Pause timer' : 'Resume timer'}
              className="p-1 text-[#948BB0] hover:text-white rounded cursor-pointer"
            >
              {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            type="button"
            onClick={handleFinishAndGrade}
            className="btn-violet px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            Finish &amp; Grade ({answeredCount}/{activeQuestions.length})
          </button>
        </div>
      </div>

      {/* Numbered Question Navigator + Live Score Counter */}
      <div className="surface-panel rounded-xl p-4 mb-6 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-violet-300/12">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <span className="font-medium text-[#DDD6F3]">
              Question {currentIndex + 1} of {activeQuestions.length}
            </span>
            <span className="font-mono tabular-nums text-[#948BB0]">
              {answeredCount}/{activeQuestions.length} answered
            </span>
          </div>

          <div
            className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums"
            aria-live="polite"
            aria-label="Live score counter"
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/12 border border-emerald-400/25 text-emerald-300 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Correct: {liveScore.correct}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-500/12 border border-rose-400/25 text-rose-300 font-semibold">
              <XCircle className="w-3.5 h-3.5" />
              Wrong: {liveScore.wrong}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-500/18 border border-violet-400/35 text-violet-100 font-semibold">
              Score: {liveScore.earnedPoints}/{liveScore.possiblePoints} pts ({liveScore.pct}%)
            </span>
          </div>
        </div>

        {/* Live accuracy progress bar */}
        <div className="h-1.5 w-full rounded-full bg-[#0C0A14] overflow-hidden flex">
          {liveScore.correct > 0 && (
            <div
              className="h-full bg-emerald-400 transition-all duration-300"
              style={{ width: `${(liveScore.correct / activeQuestions.length) * 100}%` }}
            />
          )}
          {liveScore.partial > 0 && (
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{ width: `${(liveScore.partial / activeQuestions.length) * 100}%` }}
            />
          )}
          {liveScore.wrong > 0 && (
            <div
              className="h-full bg-rose-400 transition-all duration-300"
              style={{ width: `${(liveScore.wrong / activeQuestions.length) * 100}%` }}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {activeQuestions.map((q, idx) => {
            const a = attempts[q.id];
            const isCurr = idx === currentIndex;
            const hasResponse =
              q.type === 'mcq'
                ? Boolean(a?.selectedOption)
                : Boolean((a?.textAnswer ?? '').trim()) || Boolean(a?.answerFile);

            let styles =
              'border-violet-300/15 bg-[#0C0A14] text-[#9F96BA] hover:border-violet-400/40 hover:text-white';
            if (a?.submitted) {
              if (a.isCorrect) {
                styles = 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200';
              } else if (a.earnedPoints > 0) {
                styles = 'border-amber-400/45 bg-amber-500/15 text-amber-200';
              } else {
                styles = 'border-rose-400/45 bg-rose-500/15 text-rose-200';
              }
            } else if (hasResponse) {
              styles = 'border-violet-400/55 bg-violet-600/25 text-violet-100';
            }
            if (isCurr) {
              styles = `${styles} ring-2 ring-violet-400 ring-offset-2 ring-offset-[#120F1F] font-semibold text-white`;
            }

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => {
                  setCurrentIndex(idx);
                  setGradeError(null);
                  setShowModelFallback(false);
                }}
                aria-label={`Go to question ${idx + 1} (${q.difficulty})`}
                className={`w-9 h-8 rounded-md border font-mono text-xs tabular-nums transition-all cursor-pointer ${styles}`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Question Card */}
      <div className="surface-panel rounded-2xl p-6 sm:p-9 space-y-6">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs mb-3">
            <span className={`font-semibold ${tierColor}`}>
              {difficultyLabel(currentQuestion.difficulty)} · {currentQuestion.bloomLevel}
            </span>
            <span aria-hidden="true" className="text-violet-300/30">
              ·
            </span>
            <span className="font-mono tabular-nums text-violet-200">
              {currentQuestion.points} pts
            </span>
            <span aria-hidden="true" className="text-violet-300/30">
              ·
            </span>
            <span className="text-[#C4BDD6]">{questionTypeLabel(currentQuestion.type)}</span>
            <span aria-hidden="true" className="text-violet-300/30">
              ·
            </span>
            <span className="text-[#948BB0]">{currentQuestion.topic}</span>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="text-lg sm:text-xl font-medium text-white leading-relaxed max-w-[70ch] flex-1">
              <MathText text={currentQuestion.prompt} />
            </h2>
            {onUpdateQuestionDiagram && !currentQuestion.diagram && (
              <button
                type="button"
                onClick={() => handleGenerateDiagram(currentQuestion)}
                disabled={diagramBusyId !== null}
                className="btn-ghost-dark inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md shrink-0 cursor-pointer disabled:opacity-45"
              >
                {diagramBusyId === currentQuestion.id ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />
                    Drawing…
                  </>
                ) : (
                  <>
                    <PenTool className="w-3.5 h-3.5" />
                    Diagram
                  </>
                )}
              </button>
            )}
          </div>

          {currentQuestion.diagram && (
            <div className="mt-4">
              <QuestionDiagram
                questionOrder={currentQuestion.order}
                diagram={currentQuestion.diagram}
                isBusy={diagramBusyId === currentQuestion.id}
                onRegenerate={
                  onUpdateQuestionDiagram
                    ? () => handleGenerateDiagram(currentQuestion)
                    : undefined
                }
              />
            </div>
          )}
        </div>

        {/* MCQ Choices */}
        {currentQuestion.type === 'mcq' && (
          <div className="space-y-2.5">
            {currentQuestion.options.map((opt, idx) => {
              const letter = LETTERS[idx] ?? String(idx + 1);
              const isSelected = currentAttempt?.selectedOption === opt;
              const isCorrectOption =
                opt.trim().toLowerCase() === currentQuestion.correctAnswer.trim().toLowerCase();
              const submitted = Boolean(currentAttempt?.submitted);

              let cls =
                'border-violet-300/15 bg-[#0D0B15] text-[#DDD6F3] hover:border-violet-400/50 hover:bg-violet-600/12';
              if (submitted) {
                if (isCorrectOption) {
                  cls = 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100 font-medium';
                } else if (isSelected && !isCorrectOption) {
                  cls = 'border-rose-400/50 bg-rose-500/15 text-rose-100';
                } else {
                  cls = 'border-violet-300/10 bg-[#0B0912] text-[#7D7499]';
                }
              } else if (isSelected) {
                cls =
                  'border-violet-400 bg-violet-600/25 text-white font-medium shadow-[0_0_24px_-10px_rgba(139,92,246,0.85)]';
              }

              return (
                <button
                  key={`${currentQuestion.id}-opt-${idx}`}
                  type="button"
                  onClick={() => selectMcqOption(currentQuestion, opt)}
                  disabled={submitted}
                  className={`w-full text-left px-4 py-3.5 rounded-lg border flex items-start gap-3.5 text-sm transition-all ${
                    submitted ? 'cursor-default' : 'cursor-pointer'
                  } ${cls}`}
                >
                  <span className="font-mono text-xs font-semibold text-[#948BB0] mt-0.5 shrink-0">
                    {letter}.
                  </span>
                  <span className="flex-1 leading-relaxed">
                    <MathText text={opt} />
                  </span>
                  {submitted && isCorrectOption && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  )}
                  {submitted && isSelected && !isCorrectOption && (
                    <XCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}

            {!currentAttempt?.submitted && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <p className="text-xs text-[#948BB0]">
                  {currentAttempt?.selectedOption
                    ? 'Submit to score this answer now, or keep answering and click Finish & Grade at the end.'
                    : 'Select an option first before the actual answer can be revealed and scored.'}
                </p>
                <button
                  type="button"
                  onClick={() => checkSingleMcq(currentQuestion)}
                  disabled={!currentAttempt?.selectedOption}
                  className="btn-ghost-dark inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Submit &amp; Score Answer
                </button>
              </div>
            )}
          </div>
        )}

        {/* Theoretical Response: Type In OR Upload Answer */}
        {currentQuestion.type !== 'mcq' && (
          <div className="space-y-4">
            <input
              ref={answerFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf,.txt,.md"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                attachAnswerFile(currentQuestion, e.target.files?.[0]);
                e.target.value = '';
              }}
              className="hidden"
              aria-label="Upload your written or handwritten answer"
            />

            {/* Answer Method Switcher: Type vs Upload */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="inline-flex items-center p-1 bg-[#0C0A14] border border-violet-300/15 rounded-lg"
                role="tablist"
                aria-label="Choose how to answer this theoretical question"
              >
                {(() => {
                  const activeMode = currentAttempt?.answerMode ?? 'type';
                  return (
                    <>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeMode === 'type'}
                        onClick={() =>
                          setAttempts((prev) => ({
                            ...prev,
                            [currentQuestion.id]: {
                              ...prev[currentQuestion.id],
                              answerMode: 'type',
                              submitted: prev[currentQuestion.id]?.submitted ?? false,
                              earnedPoints: prev[currentQuestion.id]?.earnedPoints ?? 0,
                              isCorrect: prev[currentQuestion.id]?.isCorrect ?? false,
                            },
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                          activeMode === 'type'
                            ? 'bg-violet-600/35 text-white border border-violet-400/35 shadow-[0_0_12px_rgba(124,58,237,0.3)]'
                            : 'text-[#A9A0C4] hover:text-white border border-transparent'
                        }`}
                      >
                        <Keyboard className="w-3.5 h-3.5" />
                        Type Answer
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeMode === 'upload'}
                        onClick={() =>
                          setAttempts((prev) => ({
                            ...prev,
                            [currentQuestion.id]: {
                              ...prev[currentQuestion.id],
                              answerMode: 'upload',
                              submitted: prev[currentQuestion.id]?.submitted ?? false,
                              earnedPoints: prev[currentQuestion.id]?.earnedPoints ?? 0,
                              isCorrect: prev[currentQuestion.id]?.isCorrect ?? false,
                            },
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                          activeMode === 'upload'
                            ? 'bg-violet-600/35 text-white border border-violet-400/35 shadow-[0_0_12px_rgba(124,58,237,0.3)]'
                            : 'text-[#A9A0C4] hover:text-white border border-transparent'
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload Answer
                        {currentAttempt?.answerFile && (
                          <span className="ml-0.5 text-emerald-300">•</span>
                        )}
                      </button>
                    </>
                  );
                })()}
              </div>

              <span className="text-xs text-[#948BB0]">
                Type directly or upload a photo, PDF, or text file
              </span>
            </div>

            {/* Mode 2: Type In */}
            {(currentAttempt?.answerMode ?? 'type') === 'type' && (
              <textarea
                rows={currentQuestion.type === 'essay' ? 7 : 4}
                value={currentAttempt?.textAnswer ?? ''}
                onChange={(e) =>
                  setAttempts((prev) => ({
                    ...prev,
                    [currentQuestion.id]: {
                      ...prev[currentQuestion.id],
                      textAnswer: e.target.value,
                      answerMode: 'type',
                      submitted: false,
                      earnedPoints: 0,
                      isCorrect: false,
                      evaluation: undefined,
                    },
                  }))
                }
                placeholder={
                  currentQuestion.type === 'essay'
                    ? 'Structure your argument clearly with definitions, reasoning, and formulas. Click Finish & Grade when done to evaluate everything at once…'
                    : 'Write your answer here. It will be graded automatically when you click Finish & Grade…'
                }
                maxLength={4000}
                disabled={isGradingOne}
                className="input-obsidian w-full px-4 py-3 text-sm rounded-lg resize-y"
              />
            )}

            {/* Mode 3: Upload Answer (Photo/Scan, PDF, or Text) */}
            {(currentAttempt?.answerMode ?? 'type') === 'upload' && (
              <div className="space-y-3">
                {!currentAttempt?.answerFile ? (
                  <div
                    onDragOver={(e: DragEvent<HTMLDivElement>) => {
                      e.preventDefault();
                      setIsDraggingAnswer(true);
                    }}
                    onDragLeave={() => setIsDraggingAnswer(false)}
                    onDrop={(e: DragEvent<HTMLDivElement>) => {
                      e.preventDefault();
                      setIsDraggingAnswer(false);
                      attachAnswerFile(currentQuestion, e.dataTransfer.files?.[0]);
                    }}
                    onClick={() => answerFileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        answerFileInputRef.current?.click();
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label="Upload an image, PDF, or text file of your answer"
                    className={`rounded-xl border border-dashed p-7 text-center transition-all cursor-pointer ${
                      isDraggingAnswer
                        ? 'border-violet-400 bg-violet-600/18'
                        : 'border-violet-400/30 bg-[#0D0B15] hover:border-violet-400/55 hover:bg-violet-600/10'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-lg bg-violet-500/15 border border-violet-400/30 text-violet-300 flex items-center justify-center mx-auto mb-3">
                      <Upload className="w-4 h-4" />
                    </div>
                    <p className="text-sm font-medium text-white mb-1">
                      Drop your answer file here or click to browse
                    </p>
                    <p className="text-xs text-[#948BB0]">
                      Supports handwritten photos (JPG, PNG, WebP), PDF documents, or .txt / .md files up to 8 MB
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-violet-400/30 bg-[#0D0B15] overflow-hidden">
                    {currentAttempt.answerFile.mimeType.startsWith('image/') ? (
                      <div className="bg-[#09080F] p-3 flex justify-center">
                        <img
                          src={currentAttempt.answerFile.dataUrl}
                          alt={`Your uploaded answer: ${currentAttempt.answerFile.fileName}`}
                          referrerPolicy="no-referrer"
                          onClick={() =>
                            setPreviewAnswerImage({
                              dataUrl: currentAttempt.answerFile!.dataUrl,
                              fileName: currentAttempt.answerFile!.fileName,
                            })
                          }
                          className="max-h-64 w-auto rounded-lg object-contain cursor-zoom-in"
                        />
                      </div>
                    ) : (
                      <div className="p-4 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-violet-500/20 border border-violet-400/30 text-violet-300 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate">
                            {currentAttempt.answerFile.fileName}
                          </p>
                          <p className="text-xs text-[#948BB0] font-mono tabular-nums">
                            {formatFileSize(currentAttempt.answerFile.sizeBytes)} · PDF ready to grade
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="px-4 py-2.5 bg-[#120F1F] border-t border-violet-300/12 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-emerald-300 font-medium truncate">
                        Attached: {currentAttempt.answerFile.fileName} (
                        {formatFileSize(currentAttempt.answerFile.sizeBytes)})
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => answerFileInputRef.current?.click()}
                          disabled={isGradingOne}
                          className="font-medium text-violet-300 hover:text-violet-200 cursor-pointer disabled:opacity-45"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAnswerFile(currentQuestion)}
                          disabled={isGradingOne}
                          aria-label="Remove uploaded answer file"
                          className="p-1 text-[#948BB0] hover:text-rose-300 cursor-pointer disabled:opacity-45"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <textarea
                  rows={2}
                  value={currentAttempt?.textAnswer ?? ''}
                  onChange={(e) =>
                    setAttempts((prev) => ({
                      ...prev,
                      [currentQuestion.id]: {
                        ...prev[currentQuestion.id],
                        textAnswer: e.target.value,
                        submitted: false,
                        earnedPoints: 0,
                        isCorrect: false,
                        evaluation: undefined,
                      },
                    }))
                  }
                  placeholder="Optional extra note or final value to go with your uploaded work…"
                  maxLength={1000}
                  disabled={isGradingOne}
                  className="input-obsidian w-full px-3.5 py-2 text-xs rounded-lg resize-y"
                />
              </div>
            )}

            {/* Compact chip if user switched back to Type tab while still having a file attached */}
            {(currentAttempt?.answerMode ?? 'type') === 'type' && currentAttempt?.answerFile && (
              <div className="px-3.5 py-2 rounded-lg bg-violet-600/12 border border-violet-400/25 flex items-center justify-between gap-2 text-xs">
                <span className="text-violet-200 flex items-center gap-2 truncate">
                  <FileText className="w-3.5 h-3.5 shrink-0 text-violet-300" />
                  Attached file will also be graded: {currentAttempt.answerFile.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => removeAnswerFile(currentQuestion)}
                  className="text-rose-300 hover:text-rose-200 font-medium shrink-0 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => gradeSingleConstructed(currentQuestion)}
                disabled={
                  isGradingOne ||
                  (!(currentAttempt?.textAnswer ?? '').trim() && !currentAttempt?.answerFile)
                }
                className="btn-ghost-dark inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isGradingOne ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Checking…
                  </>
                ) : (
                  'Check This Answer Now'
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowModelFallback((v) => !v)}
                disabled={
                  !(currentAttempt?.textAnswer ?? '').trim() && !currentAttempt?.answerFile
                }
                className="text-xs font-medium text-[#A9A0C4] hover:text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {showModelFallback ? 'Hide Self-Grade Rubric' : 'Self-Grade with Rubric'}
              </button>

              {!(currentAttempt?.textAnswer ?? '').trim() && !currentAttempt?.answerFile && (
                <span className="text-xs text-[#948BB0]">
                  Type or upload your own answer first to unlock the actual answer.
                </span>
              )}
            </div>

            {gradeError && (
              <div
                role="alert"
                className="p-3 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
                <span>{gradeError}</span>
              </div>
            )}
          </div>
        )}

        {/* Fullscreen Uploaded Answer Image Preview */}
        {previewAnswerImage && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Preview of ${previewAnswerImage.fileName}`}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm p-4 sm:p-8 flex items-center justify-center"
            onClick={() => setPreviewAnswerImage(null)}
          >
            <div
              className="max-w-4xl w-full rounded-2xl overflow-hidden border border-violet-300/30 bg-[#120F1F]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-violet-300/15 flex items-center justify-between gap-4">
                <span className="text-xs font-mono text-violet-200 truncate">
                  {previewAnswerImage.fileName}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewAnswerImage(null)}
                  aria-label="Close image preview"
                  className="p-1.5 text-[#C4BDD6] hover:text-white rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 bg-[#09080F] flex justify-center">
                <img
                  src={previewAnswerImage.dataUrl}
                  alt={previewAnswerImage.fileName}
                  referrerPolicy="no-referrer"
                  className="max-h-[75vh] w-auto object-contain rounded"
                />
              </div>
            </div>
          </div>
        )}

        {/* Inline Instant Feedback (only after user provides & submits/checks an answer) */}
        {(currentAttempt?.submitted ||
          (showModelFallback &&
            (currentQuestion.type === 'mcq'
              ? Boolean(currentAttempt?.selectedOption)
              : Boolean((currentAttempt?.textAnswer ?? '').trim()) ||
                Boolean(currentAttempt?.answerFile)))) && (
          <div className="p-5 rounded-lg bg-[#0D0B16] border border-violet-400/25 space-y-4">
            {currentAttempt?.submitted && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-violet-300/15">
                <p
                  className={`text-sm font-semibold flex items-center gap-1.5 ${
                    currentAttempt.isCorrect
                      ? 'text-emerald-300'
                      : currentAttempt.earnedPoints > 0
                        ? 'text-amber-300'
                        : 'text-rose-300'
                  }`}
                >
                  {currentAttempt.isCorrect ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertCircle className="w-4 h-4" />
                  )}
                  {currentAttempt.isCorrect
                    ? 'Full Credit'
                    : currentAttempt.earnedPoints > 0
                      ? 'Partial Credit'
                      : 'Incorrect / Needs Review'}
                </p>
                <span className="font-mono text-sm font-semibold text-white tabular-nums">
                  {currentAttempt.earnedPoints} / {currentQuestion.points} pts
                </span>
              </div>
            )}

            {currentAttempt?.evaluation && (
              <div className="space-y-3 text-sm">
                {currentAttempt.evaluation.transcribedAnswer && (
                  <div className="text-xs text-[#DDD6F3] leading-relaxed bg-[#141024] border border-violet-300/15 rounded-lg p-3">
                    <span className="block text-[10px] uppercase tracking-wider text-violet-300 font-semibold mb-1">
                      Read from your uploaded work
                    </span>
                    <MathText text={currentAttempt.evaluation.transcribedAnswer} />
                  </div>
                )}
                <p className="text-[#DDD6F3] leading-relaxed">
                  <MathText text={currentAttempt.evaluation.feedback} />
                </p>
                {currentAttempt.evaluation.strengths.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-emerald-300 mb-1">What went well</p>
                    <ul className="space-y-1 text-xs text-[#C4BDD6]">
                      {currentAttempt.evaluation.strengths.map((s, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                          <span>
                            <MathText text={s} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {currentAttempt.evaluation.missingPoints.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-rose-300 mb-1">Errors / Missing Points</p>
                    <ul className="space-y-1 text-xs text-[#C4BDD6]">
                      {currentAttempt.evaluation.missingPoints.map((m, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="font-mono text-rose-300 shrink-0">×</span>
                          <span>
                            <MathText text={m} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {currentQuestion.type !== 'mcq' &&
              currentQuestion.rubric.length > 0 &&
              showModelFallback && (
                <div className="space-y-2 pt-2 border-t border-violet-300/12">
                  <p className="text-xs font-semibold text-violet-200">
                    Check the rubric points you included to self-score:
                  </p>
                  {currentQuestion.rubric.map((criterion, idx) => {
                    const checked = (currentAttempt?.selfCheckedRubric ?? []).includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => toggleRubricCriterion(currentQuestion, idx)}
                        className="w-full text-left flex items-start gap-2.5 text-xs text-[#DDD6F3] py-1 cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 mt-0.5 ${
                            checked
                              ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                              : 'border-violet-300/30 bg-transparent'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span>
                          <MathText text={criterion} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

            <div className="space-y-2 text-sm pt-2 border-t border-violet-300/12">
              <p className="text-xs font-semibold text-emerald-300">
                {currentQuestion.type === 'mcq' ? 'Actual Correct Answer' : 'Actual Model Answer'}
              </p>
              <p className="text-white leading-relaxed whitespace-pre-line">
                <MathText text={currentQuestion.correctAnswer} />
              </p>
              <p className="text-xs text-[#C4BDD6] leading-relaxed pt-1">
                <MathText text={currentQuestion.explanation} />
              </p>
              <p className="text-xs text-[#948BB0] pt-1">Source: {currentQuestion.sourceHint}</p>
            </div>

            <AnswerExplainer question={currentQuestion} />
          </div>
        )}

        {/* Navigation & Finish Footer */}
        <div className="pt-4 border-t border-violet-300/15 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              setCurrentIndex((i) => Math.max(0, i - 1));
              setGradeError(null);
              setShowModelFallback(false);
            }}
            disabled={currentIndex === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#C4BDD6] hover:text-white hover:bg-violet-600/15 rounded-md disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Previous
          </button>

          {isLastQuestion ? (
            <button
              type="button"
              onClick={handleFinishAndGrade}
              className="btn-violet inline-flex items-center gap-1.5 px-6 py-2.5 text-sm font-semibold rounded-md cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Finish &amp; Grade My Work
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setCurrentIndex((i) => Math.min(activeQuestions.length - 1, i + 1));
                setGradeError(null);
                setShowModelFallback(false);
              }}
              className="btn-violet inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold rounded-md cursor-pointer"
            >
              Next Question
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
