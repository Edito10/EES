import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  PenTool,
  Play,
  Printer,
  Search,
} from 'lucide-react';
import type { DifficultyTier, ExamQuestion, GeneratedExam, QuestionDiagram as QuestionDiagramData } from '../types/exam';
import {
  downloadExamJson,
  downloadExamMarkdown,
  formatDateShort,
  getTierStats,
  questionTypeLabel,
} from '../utils/export';
import { AnswerExplainer } from './AnswerExplainer';
import { MathText } from './MathText';
import { QuestionDiagram } from './QuestionDiagram';

interface ExamPaperViewProps {
  exam: GeneratedExam;
  onStartPractice: (filterTier?: DifficultyTier | 'all') => void;
  onUpdateQuestionDiagram: (questionId: string, diagram: QuestionDiagramData | null) => Promise<void>;
  onToast: (message: string) => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const SECTION_META: Record<
  DifficultyTier,
  { heading: string; subtitle: string; textColor: string }
> = {
  easy: {
    heading: 'Section I · Easy',
    subtitle: 'Foundational definitions, recall, and core concepts',
    textColor: 'text-emerald-300 print:text-emerald-800',
  },
  medium: {
    heading: 'Section II · Medium',
    subtitle: 'Applied problem solving, comparison, and analysis',
    textColor: 'text-amber-300 print:text-amber-800',
  },
  hard: {
    heading: 'Section III · Hard',
    subtitle: 'Synthesis, evaluation, proofs, and edge-case reasoning',
    textColor: 'text-rose-300 print:text-rose-800',
  },
};

export function ExamPaperView({
  exam,
  onStartPractice,
  onUpdateQuestionDiagram,
  onToast,
}: ExamPaperViewProps) {
  const [tierFilter, setTierFilter] = useState<'all' | DifficultyTier>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllAnswers, setShowAllAnswers] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [diagramBusyId, setDiagramBusyId] = useState<string | null>(null);

  const stats = useMemo(() => getTierStats(exam), [exam]);

  const filteredQuestions = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return exam.questions.filter((q) => {
      if (tierFilter !== 'all' && q.difficulty !== tierFilter) return false;
      if (!qLower) return true;
      return (
        q.prompt.toLowerCase().includes(qLower) ||
        q.topic.toLowerCase().includes(qLower) ||
        q.bloomLevel.toLowerCase().includes(qLower) ||
        q.sourceHint.toLowerCase().includes(qLower)
      );
    });
  }, [exam.questions, tierFilter, searchQuery]);

  const groupedSections = useMemo(() => {
    const tiers: DifficultyTier[] = ['easy', 'medium', 'hard'];
    return tiers
      .map((tier) => ({
        tier,
        meta: SECTION_META[tier],
        questions: filteredQuestions.filter((q) => q.difficulty === tier),
        points: filteredQuestions
          .filter((q) => q.difficulty === tier)
          .reduce((sum, q) => sum + q.points, 0),
      }))
      .filter((s) => s.questions.length > 0);
  }, [filteredQuestions]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyQuestion = async (q: ExamQuestion) => {
    const lines = [`Question ${q.order} (${q.difficulty.toUpperCase()} · ${q.points} pts)`, q.prompt];
    if (q.type === 'mcq' && q.options.length > 0) {
      q.options.forEach((opt, i) => lines.push(`${LETTERS[i] ?? i + 1}. ${opt}`));
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(q.id);
      onToast(`Copied Question ${q.order} to clipboard.`);
      window.setTimeout(() => setCopiedId((curr) => (curr === q.id ? null : curr)), 1800);
    } catch {
      onToast('Clipboard access was unavailable.');
    }
  };

  const handleGenerateDiagram = async (q: ExamQuestion) => {
    if (diagramBusyId) return;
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
      onToast(
        q.diagram
          ? `Redrew diagram for Question ${q.order}.`
          : `Added diagram to Question ${q.order}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to generate diagram.');
    } finally {
      setDiagramBusyId(null);
    }
  };

  const handleRemoveDiagram = async (q: ExamQuestion) => {
    setDiagramBusyId(q.id);
    try {
      await onUpdateQuestionDiagram(q.id, null);
      onToast(`Removed diagram from Question ${q.order}.`);
    } catch {
      onToast('Could not remove diagram.');
    } finally {
      setDiagramBusyId(null);
    }
  };

  const handleToggleAllAnswers = () => {
    const next = !showAllAnswers;
    setShowAllAnswers(next);
    if (next) {
      setExpandedIds(new Set(exam.questions.map((q) => q.id)));
    } else {
      setExpandedIds(new Set());
    }
  };

  const easyPct =
    stats.totalPoints > 0 ? Math.round((stats.points.easy / stats.totalPoints) * 100) : 0;
  const mediumPct =
    stats.totalPoints > 0 ? Math.round((stats.points.medium / stats.totalPoints) * 100) : 0;
  const hardPct = stats.totalPoints > 0 ? Math.max(0, 100 - easyPct - mediumPct) : 0;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 section-enter print:max-w-none print:px-0 print:py-0">
      {/* Toolbar (hidden on print) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 print:hidden">
        <div
          className="inline-flex items-center p-1 bg-[#110E1C] border border-violet-300/15 rounded-lg self-start overflow-x-auto max-w-full"
          role="group"
          aria-label="Filter questions by difficulty"
        >
          {(
            [
              { id: 'all', label: `All (${stats.totalQuestions})` },
              { id: 'easy', label: `Easy (${stats.counts.easy})` },
              { id: 'medium', label: `Medium (${stats.counts.medium})` },
              { id: 'hard', label: `Hard (${stats.counts.hard})` },
            ] as const
          ).map((tab) => {
            const active = tierFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTierFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-violet-600/35 text-white border border-violet-400/35 shadow-[0_0_12px_rgba(124,58,237,0.3)]'
                    : 'text-[#A9A0C4] hover:text-white border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleAllAnswers}
            className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showAllAnswers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showAllAnswers ? 'Hide Answer Key' : 'Show Answer Key'}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((v) => !v)}
              aria-expanded={showExportMenu}
              className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {showExportMenu && (
              <>
                <div
                  className="fixed inset-0 z-10"
                  onClick={() => setShowExportMenu(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 mt-1.5 w-52 bg-[#161224] border border-violet-300/25 rounded-lg shadow-[0_18px_40px_rgba(0,0,0,0.85)] py-1.5 z-20">
                  <button
                    type="button"
                    onClick={() => {
                      downloadExamMarkdown(exam, false);
                      setShowExportMenu(false);
                      onToast('Exported blank exam sheet (Markdown).');
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#DDD6F3] hover:bg-violet-600/20 hover:text-white cursor-pointer"
                  >
                    Questions only (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadExamMarkdown(exam, true);
                      setShowExportMenu(false);
                      onToast('Exported exam with answer key (Markdown).');
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#DDD6F3] hover:bg-violet-600/20 hover:text-white cursor-pointer"
                  >
                    Questions + Answer Key (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadExamJson(exam);
                      setShowExportMenu(false);
                      onToast('Exported structured exam JSON.');
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#DDD6F3] hover:bg-violet-600/20 hover:text-white cursor-pointer"
                  >
                    Structured Data (.json)
                  </button>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onStartPractice(tierFilter)}
            className="btn-violet inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {tierFilter === 'all'
              ? 'Take Practice Exam'
              : `Practice ${tierFilter.charAt(0).toUpperCase() + tierFilter.slice(1)}`}
          </button>
        </div>
      </div>

      {/* Main Formal Exam Sheet (black/purple on screen, crisp white on print) */}
      <article className="surface-panel rounded-2xl overflow-hidden print:border-0 print:rounded-none print:bg-white print:text-slate-900">
        <header className="px-6 sm:px-10 pt-8 sm:pt-10 pb-7 border-b border-violet-300/15 print:border-slate-300 print:px-0 print:pt-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#948BB0] print:text-slate-500 font-mono tabular-nums mb-3">
            <span className="font-semibold text-violet-300 print:text-slate-900">
              {exam.courseCode}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatDateShort(exam.createdAt)}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate max-w-xs font-sans">Source: {exam.sourceFileName}</span>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-tight mb-3 text-white print:text-slate-900">
            {exam.examTitle}
          </h1>

          {exam.subjectSummary && (
            <p className="text-sm sm:text-[15px] text-[#C4BDD6] print:text-slate-700 leading-relaxed max-w-3xl">
              {exam.subjectSummary}
            </p>
          )}

          {/* Print-only student name / date lines */}
          <div className="hidden print:grid grid-cols-3 gap-8 pt-6 mt-6 border-t border-slate-300 text-xs text-slate-700">
            <div>Name: _______________________________</div>
            <div>Student ID: ____________________</div>
            <div>Date: _______________</div>
          </div>

          <div className="mt-7 pt-5 border-t border-violet-300/15 print:border-slate-300 grid grid-cols-2 sm:grid-cols-4 gap-6 print:mt-5 print:pt-4">
            <div>
              <p className="text-xs text-[#948BB0] print:text-slate-500 mb-1">Questions</p>
              <p className="font-mono text-xl font-semibold text-white print:text-slate-900 tabular-nums">
                {stats.totalQuestions}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#948BB0] print:text-slate-500 mb-1">Total Points</p>
              <p className="font-mono text-xl font-semibold text-violet-300 print:text-slate-900 tabular-nums">
                {stats.totalPoints}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#948BB0] print:text-slate-500 mb-1">Estimated Time</p>
              <p className="font-mono text-xl font-semibold text-white print:text-slate-900 tabular-nums">
                {exam.estimatedMinutes} min
              </p>
            </div>
            <div>
              <p className="text-xs text-[#948BB0] print:text-slate-500 mb-1">Difficulty Split</p>
              <p className="font-mono text-sm font-medium text-[#DDD6F3] print:text-slate-800 tabular-nums mt-1">
                {stats.counts.easy}E / {stats.counts.medium}M / {stats.counts.hard}H
              </p>
            </div>
          </div>

          <div className="mt-5 print:hidden">
            <div className="h-2 w-full rounded-full overflow-hidden bg-[#0B0912] flex">
              {easyPct > 0 && <div className="bg-emerald-400" style={{ width: `${easyPct}%` }} />}
              {mediumPct > 0 && <div className="bg-amber-400" style={{ width: `${mediumPct}%` }} />}
              {hardPct > 0 && <div className="bg-rose-400" style={{ width: `${hardPct}%` }} />}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs mt-2 font-mono tabular-nums">
              <span className="text-emerald-300">
                Easy: {stats.points.easy} pts ({easyPct}%)
              </span>
              <span className="text-amber-300">
                Medium: {stats.points.medium} pts ({mediumPct}%)
              </span>
              <span className="text-rose-300">
                Hard: {stats.points.hard} pts ({hardPct}%)
              </span>
            </div>
          </div>

          {exam.topicsCovered.length > 0 && (
            <p className="mt-4 text-xs text-[#948BB0] print:text-slate-600 leading-relaxed">
              <span className="font-medium text-violet-200 print:text-slate-800">
                Topics covered:
              </span>{' '}
              {exam.topicsCovered.join(' · ')}
            </p>
          )}
        </header>

        {/* Search bar (screen only) */}
        <div className="px-6 sm:px-10 py-3.5 bg-[#0C0A14] border-b border-violet-300/12 flex items-center justify-between gap-4 print:hidden">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#887EA6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by topic, keyword, or source…"
              aria-label="Filter questions"
              className="input-obsidian w-full pl-8 pr-3 py-1.5 text-xs rounded-md"
            />
          </div>
          <span className="text-xs text-[#948BB0] font-mono tabular-nums whitespace-nowrap shrink-0">
            Showing {filteredQuestions.length} of {exam.questions.length}
          </span>
        </div>

        {groupedSections.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#948BB0]">
            No questions match your current filter.
          </div>
        ) : (
          <div className="divide-y divide-violet-300/15 print:divide-slate-300">
            {groupedSections.map((section) => (
              <section key={section.tier} className="px-6 sm:px-10 py-8 print:px-0 print:py-6">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-4 border-b border-violet-300/15 print:border-slate-300 mb-6">
                  <div>
                    <h2 className={`font-display text-2xl font-semibold ${section.meta.textColor}`}>
                      {section.meta.heading}
                    </h2>
                    <p className="text-xs text-[#948BB0] print:text-slate-600 mt-0.5">
                      {section.meta.subtitle}
                    </p>
                  </div>
                  <p className="text-xs font-mono tabular-nums text-[#C4BDD6] print:text-slate-700 shrink-0">
                    {section.questions.length}{' '}
                    {section.questions.length === 1 ? 'question' : 'questions'} · {section.points}{' '}
                    pts
                  </p>
                </div>

                <div className="divide-y divide-violet-300/10 print:divide-slate-200">
                  {section.questions.map((q) => {
                    const isExpanded = showAllAnswers || expandedIds.has(q.id);
                    return (
                      <div key={q.id} className="py-6 first:pt-2 last:pb-2 break-inside-avoid">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#948BB0] print:text-slate-600">
                            <span className="font-mono font-semibold text-violet-300 print:text-slate-900 tabular-nums">
                              Q{q.order}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{q.points} pts</span>
                            <span aria-hidden="true">·</span>
                            <span>{questionTypeLabel(q.type)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{q.bloomLevel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#DDD6F3] print:text-slate-800">{q.topic}</span>
                          </div>

                          <div className="flex items-center gap-1 print:hidden">
                            <button
                              type="button"
                              onClick={() => handleGenerateDiagram(q)}
                              disabled={diagramBusyId !== null}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs text-[#A9A0C4] hover:text-white hover:bg-violet-600/20 rounded transition-colors cursor-pointer disabled:opacity-45"
                              aria-label={
                                q.diagram
                                  ? `Redraw diagram for question ${q.order}`
                                  : `Generate diagram for question ${q.order}`
                              }
                            >
                              {diagramBusyId === q.id ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />
                                  Drawing…
                                </>
                              ) : (
                                <>
                                  <PenTool className="w-3.5 h-3.5" />
                                  {q.diagram ? 'Redraw' : 'Diagram'}
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyQuestion(q)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs text-[#A9A0C4] hover:text-white hover:bg-violet-600/20 rounded transition-colors cursor-pointer"
                              aria-label={`Copy question ${q.order}`}
                            >
                              {copiedId === q.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleExpand(q.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-violet-300 hover:bg-violet-600/20 hover:text-violet-200 rounded transition-colors cursor-pointer"
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3.5 h-3.5" />
                                  Hide Key
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                  Answer &amp; Rubric
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <p className="text-[15px] text-[#F5F3FF] print:text-slate-900 leading-relaxed mb-4 max-w-[75ch]">
                          <MathText text={q.prompt} />
                        </p>

                        {q.diagram && (
                          <div className="mb-4">
                            <QuestionDiagram
                              questionOrder={q.order}
                              diagram={q.diagram}
                              isBusy={diagramBusyId === q.id}
                              onRegenerate={() => handleGenerateDiagram(q)}
                              onRemove={() => handleRemoveDiagram(q)}
                            />
                          </div>
                        )}

                        {q.type === 'mcq' && q.options.length > 0 && (
                          <ol className="space-y-2 mb-3 max-w-[72ch]">
                            {q.options.map((opt, idx) => {
                              const letter = LETTERS[idx] ?? String(idx + 1);
                              const isCorrect =
                                isExpanded &&
                                opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
                              return (
                                <li
                                  key={`${q.id}-opt-${idx}`}
                                  className={`flex items-start gap-3 px-3.5 py-2 rounded-md border text-sm ${
                                    isCorrect
                                      ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-100 font-medium print:bg-emerald-50 print:text-emerald-950 print:border-emerald-300'
                                      : 'border-violet-300/14 bg-[#0D0B15] text-[#DDD6F3] print:border-0 print:bg-transparent print:text-slate-900 print:px-0 print:py-0.5'
                                  }`}
                                >
                                  <span className="font-mono text-xs font-semibold text-[#948BB0] print:text-slate-600 mt-0.5 shrink-0">
                                    {letter}.
                                  </span>
                                  <span className="flex-1">
                                    <MathText text={opt} />
                                  </span>
                                  {isCorrect && (
                                    <span className="text-xs font-medium text-emerald-300 shrink-0 print:hidden">
                                      Correct
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ol>
                        )}

                        {q.type !== 'mcq' && !isExpanded && (
                          <div className="hidden print:block space-y-5 mt-5 mb-2">
                            {Array.from({ length: q.type === 'essay' ? 6 : 3 }).map((_, i) => (
                              <div key={i} className="border-b border-slate-300 h-3" />
                            ))}
                          </div>
                        )}

                        <p className="text-xs text-[#948BB0] print:text-slate-600 mt-2">
                          Grounded in:{' '}
                          <span className="text-[#DDD6F3] print:text-slate-800">{q.sourceHint}</span>
                        </p>

                        {isExpanded && (
                          <div className="mt-4 p-4 rounded-lg bg-[#0D0B16] border border-violet-400/22 print:bg-slate-50 print:border-slate-300 space-y-3 text-sm">
                            <div>
                              <p className="text-xs font-semibold text-violet-300 print:text-slate-800 mb-1">
                                {q.type === 'mcq' ? 'Correct Answer' : 'Model Answer'}
                              </p>
                              <p className="text-white print:text-slate-900 leading-relaxed whitespace-pre-line">
                                <MathText text={q.correctAnswer} />
                              </p>
                            </div>

                            {q.explanation && (
                              <div className="pt-3 border-t border-violet-300/12 print:border-slate-200">
                                <p className="text-xs font-semibold text-violet-300 print:text-slate-800 mb-1">
                                  Explanation
                                </p>
                                <p className="text-[#C4BDD6] print:text-slate-700 leading-relaxed">
                                  <MathText text={q.explanation} />
                                </p>
                              </div>
                            )}

                            {q.rubric.length > 0 && (
                              <div className="pt-3 border-t border-violet-300/12 print:border-slate-200">
                                <p className="text-xs font-semibold text-violet-300 print:text-slate-800 mb-1.5">
                                  Grading Rubric
                                </p>
                                <ul className="space-y-1 text-[#C4BDD6] print:text-slate-700 text-xs leading-relaxed">
                                  {q.rubric.map((criterion, idx) => (
                                    <li key={idx} className="flex items-start gap-2">
                                      <span className="font-mono text-violet-400 print:text-slate-500 shrink-0">
                                        {idx + 1}.
                                      </span>
                                      <span>
                                        <MathText text={criterion} />
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            <AnswerExplainer question={q} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </article>
    </div>
  );
}
