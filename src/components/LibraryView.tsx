import { useState } from 'react';
import { BookOpen, FileText, Play, Search, Trash2 } from 'lucide-react';
import type { GeneratedExam } from '../types/exam';
import { formatDateShort, formatFileSize, getTierStats } from '../utils/export';

interface LibraryViewProps {
  exams: GeneratedExam[];
  activeExamId: string | null;
  onOpenExam: (exam: GeneratedExam, targetView: 'paper' | 'practice') => void;
  onDeleteExam: (examId: string) => void;
  onNewExam: () => void;
}

export function LibraryView({
  exams,
  activeExamId,
  onOpenExam,
  onDeleteExam,
  onNewExam,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? exams.filter(
        (exam) =>
          exam.examTitle.toLowerCase().includes(normalized) ||
          exam.courseCode.toLowerCase().includes(normalized) ||
          exam.sourceFileName.toLowerCase().includes(normalized),
      )
    : exams;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 section-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-violet-300/15 mb-8">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight display-purple-gradient">
            Exam Library
          </h1>
          <p className="text-sm text-[#A9A0C4] mt-1">
            All exams you generate are saved to your Firebase account across sessions.
          </p>
        </div>

        {exams.length > 0 && (
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#887EA6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search exams or courses…"
              aria-label="Search saved exams"
              className="input-obsidian w-full pl-9 pr-3 py-2 text-sm rounded-md"
            />
          </div>
        )}
      </div>

      {exams.length === 0 ? (
        <div className="surface-panel rounded-2xl p-12 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-violet-500/15 border border-violet-400/30 text-violet-300 flex items-center justify-center mx-auto mb-4">
            <FileText className="w-5 h-5" />
          </div>
          <h2 className="font-display text-xl font-semibold text-white mb-2">
            No saved exams yet
          </h2>
          <p className="text-sm text-[#A9A0C4] mb-6">
            Upload your first course PDF to generate a tiered exam paper from Easy to Hard.
          </p>
          <button
            type="button"
            onClick={onNewExam}
            className="btn-violet px-5 py-2.5 text-sm font-medium rounded-md cursor-pointer"
          >
            Generate Your First Exam
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-[#A9A0C4] py-8 text-center">
          No saved exams match &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <div className="surface-panel rounded-2xl divide-y divide-violet-300/12 overflow-hidden">
          {filtered.map((exam) => {
            const stats = getTierStats(exam);
            const isActive = exam.id === activeExamId;
            const confirming = confirmDeleteId === exam.id;

            return (
              <div
                key={exam.id}
                className={`p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                  isActive ? 'bg-violet-600/12' : 'hover:bg-violet-600/6'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#948BB0] mb-1.5 font-mono tabular-nums">
                    <span className="font-semibold text-violet-300">{exam.courseCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateShort(exam.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{stats.totalQuestions} questions</span>
                    <span aria-hidden="true">·</span>
                    <span>{stats.totalPoints} pts</span>
                    {isActive && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-violet-200 font-medium font-sans">Open now</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-xl font-semibold text-white truncate">
                    {exam.examTitle}
                  </h2>
                  <p className="text-xs text-[#948BB0] mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate max-w-xs">{exam.sourceFileName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatFileSize(exam.sourceFileSizeBytes)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-300 font-mono tabular-nums">
                      {stats.counts.easy} Easy
                    </span>
                    <span aria-hidden="true">/</span>
                    <span className="text-amber-300 font-mono tabular-nums">
                      {stats.counts.medium} Medium
                    </span>
                    <span aria-hidden="true">/</span>
                    <span className="text-rose-300 font-mono tabular-nums">
                      {stats.counts.hard} Hard
                    </span>
                    {(typeof exam.lastScorePercentage === 'number' || exam.lastPractice) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-violet-200 font-medium font-mono tabular-nums">
                          Last score:{' '}
                          {Math.round(exam.lastScorePercentage ?? exam.lastPractice?.percentage ?? 0)}%
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenExam(exam, 'paper')}
                    className="btn-ghost-dark inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    View Paper
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenExam(exam, 'practice')}
                    className="btn-violet inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Practice
                  </button>

                  {confirming ? (
                    <div className="flex items-center gap-1.5 pl-1">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteExam(exam.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-2 text-xs font-medium text-[#A9A0C4] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(exam.id)}
                      aria-label={`Delete ${exam.examTitle}`}
                      className="p-2 text-[#887EA6] hover:text-rose-300 hover:bg-rose-500/15 rounded-md transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
