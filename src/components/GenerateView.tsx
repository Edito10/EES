import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Minus,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ExamConfig, QuestionType } from '../types/exam';
import { formatFileSize } from '../utils/export';

interface GenerateViewProps {
  config: ExamConfig;
  onConfigChange: (next: ExamConfig) => void;
  selectedFile: File | null;
  onFileSelect: (file: File | null) => void;
  onGenerate: () => void;
  isGenerating: boolean;
  generationStage: string;
  error: string | null;
  onDismissError: () => void;
  triggerFilePickerSignal: number;
  recentCount: number;
  onOpenLibrary: () => void;
}

const QUESTION_TYPE_OPTIONS: Array<{
  id: QuestionType;
  label: string;
  description: string;
}> = [
  { id: 'mcq', label: 'Multiple Choice', description: '4 options with single best answer' },
  { id: 'short_answer', label: 'Short Answer', description: '2–4 sentence response or calculation' },
  { id: 'essay', label: 'Essay / Problem', description: 'In-depth synthesis, proof, or analysis' },
];

const HERO_IMAGE_PATH = '/src/assets/images/hero_academic_desk_1797761009408.jpg';
const MAX_SIZE_BYTES = 15 * 1024 * 1024;

export function GenerateView({
  config,
  onConfigChange,
  selectedFile,
  onFileSelect,
  onGenerate,
  isGenerating,
  generationStage,
  error,
  onDismissError,
  triggerFilePickerSignal,
  recentCount,
  onOpenLibrary,
}: GenerateViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    if (triggerFilePickerSignal > 0 && inputRef.current) {
      inputRef.current.click();
    }
  }, [triggerFilePickerSignal]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      setShowPreview(false);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  const validateAndAttach = (file: File | undefined | null) => {
    if (!file) return;
    setLocalError(null);
    onDismissError();
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      setLocalError('Please select a PDF file (.pdf). Other file formats are not supported.');
      return;
    }
    if (file.size === 0) {
      setLocalError('This PDF file appears to be empty.');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setLocalError('This PDF exceeds the 15 MB limit. Please upload a smaller course document.');
      return;
    }
    onFileSelect(file);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    validateAndAttach(e.target.files?.[0]);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    validateAndAttach(e.dataTransfer.files?.[0]);
  };

  const toggleType = (typeId: QuestionType) => {
    const exists = config.questionTypes.includes(typeId);
    if (exists && config.questionTypes.length === 1) {
      return;
    }
    const next = exists
      ? config.questionTypes.filter((t) => t !== typeId)
      : [...config.questionTypes, typeId];
    onConfigChange({ ...config, questionTypes: next });
  };

  const adjustTier = (key: 'easyCount' | 'mediumCount' | 'hardCount', delta: number) => {
    const nextVal = Math.max(0, Math.min(12, config[key] + delta));
    const next = { ...config, [key]: nextVal };
    const total = next.easyCount + next.mediumCount + next.hardCount;
    if (total === 0 || total > 30) return;
    onConfigChange(next);
  };

  const totalQuestions = config.easyCount + config.mediumCount + config.hardCount;
  const estPoints = config.easyCount * 3 + config.mediumCount * 6 + config.hardCount * 11;
  const estMinutes = Math.max(10, config.easyCount * 2 + config.mediumCount * 4 + config.hardCount * 7);
  const easyPct = totalQuestions > 0 ? Math.round((config.easyCount / totalQuestions) * 100) : 0;
  const mediumPct = totalQuestions > 0 ? Math.round((config.mediumCount / totalQuestions) * 100) : 0;
  const hardPct = totalQuestions > 0 ? Math.max(0, 100 - easyPct - mediumPct) : 0;

  const activeError = localError || error;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 section-enter">
      {/* Editorial Hero Header */}
      <div className="max-w-3xl mb-10">
        <p className="text-xs font-medium text-violet-300/90 mb-3 tracking-wide">
          Course PDF to structured examination · Easy, Medium, and Hard
        </p>
        <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.1] mb-4 display-purple-gradient">
          Build tiered exam papers directly from your course material.
        </h1>
        <p className="text-base sm:text-lg text-[#C4BDD6] leading-relaxed max-w-2xl">
          Upload lecture notes, chapters, or study guides as a PDF. EDWARDS ESCALE generates
          questions grounded in your document—progressing from foundational recall to applied
          analysis and hard synthesis—with a built-in AI tutor to explain every answer.
        </p>
        {recentCount > 0 && (
          <button
            type="button"
            onClick={onOpenLibrary}
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-violet-300 hover:text-violet-200 cursor-pointer transition-colors"
          >
            Open {recentCount} saved {recentCount === 1 ? 'exam' : 'exams'} in Library
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Main 2-column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Zone */}
        <div className="lg:col-span-7 space-y-6">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleFileChange}
            className="hidden"
            aria-label="Upload course PDF"
          />

          {!selectedFile ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
              role="button"
              tabIndex={0}
              aria-label="Drop a course PDF here or click to browse"
              className={`surface-panel surface-panel-hover border-dashed rounded-2xl p-8 sm:p-11 text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                isDragging
                  ? 'border-violet-400 bg-violet-600/15 shadow-[0_0_40px_rgba(124,58,237,0.3)]'
                  : 'border-violet-400/30'
              }`}
            >
              <div className="w-13 h-13 rounded-xl bg-violet-500/15 border border-violet-400/30 text-violet-300 flex items-center justify-center mx-auto mb-4 shadow-[0_0_24px_rgba(124,58,237,0.25)]">
                <Upload className="w-5 h-5" />
              </div>
              <h2 className="font-display text-2xl font-semibold text-white mb-1.5">
                Drop your course PDF here
              </h2>
              <p className="text-sm text-[#A9A0C4] mb-6">
                Or click to browse from your computer · PDF format up to 15 MB
              </p>
              <span className="btn-ghost-dark inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium rounded-md">
                Choose PDF File
              </span>
            </div>
          ) : (
            <div className="surface-panel rounded-2xl overflow-hidden">
              <div className="p-6 flex items-start justify-between gap-4">
                <div className="flex items-start gap-4 min-w-0">
                  <div className="w-11 h-11 rounded-lg bg-violet-500/20 border border-violet-400/35 text-violet-300 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-emerald-300 mb-1 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      Ready to analyze
                    </p>
                    <h2 className="text-base font-semibold text-white truncate">
                      {selectedFile.name}
                    </h2>
                    <p className="text-xs text-[#A9A0C4] mt-1 font-mono tabular-nums">
                      {formatFileSize(selectedFile.size)} · PDF Document
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowPreview((p) => !p)}
                    className="btn-ghost-dark inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {showPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showPreview ? 'Hide Preview' : 'Preview'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError(null);
                      onFileSelect(null);
                    }}
                    disabled={isGenerating}
                    aria-label="Remove selected PDF"
                    className="p-2 text-[#9F96BA] hover:text-rose-300 hover:bg-rose-500/15 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="px-6 py-3 bg-[#0C0A14] border-t border-violet-300/12 flex items-center justify-between text-xs text-[#A9A0C4]">
                <span>Want to test a different chapter or syllabus?</span>
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={isGenerating}
                  className="font-medium text-violet-300 hover:text-violet-200 cursor-pointer disabled:opacity-50"
                >
                  Replace PDF
                </button>
              </div>

              {showPreview && previewUrl && (
                <div className="border-t border-violet-300/12 bg-[#09080F] h-[420px]">
                  <iframe
                    src={previewUrl}
                    title={`Preview of ${selectedFile.name}`}
                    className="w-full h-full border-0"
                  />
                </div>
              )}
            </div>
          )}

          {/* Optional Exam Metadata & Topic Focus */}
          <div className="surface-panel rounded-2xl p-6 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Optional Instructions &amp; Focus Areas
              </h3>
              <p className="text-xs text-[#948BB0] mt-1">
                Leave blank to auto-detect title, course code, and cover the entire PDF evenly.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="exam-title-input"
                  className="block text-xs font-medium text-[#C4BDD6] mb-1.5"
                >
                  Exam Title
                </label>
                <input
                  id="exam-title-input"
                  type="text"
                  value={config.customTitle}
                  onChange={(e) => onConfigChange({ ...config, customTitle: e.target.value })}
                  placeholder="Auto-detected from PDF"
                  maxLength={140}
                  disabled={isGenerating}
                  className="input-obsidian w-full px-3.5 py-2 text-sm rounded-md disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="course-code-input"
                  className="block text-xs font-medium text-[#C4BDD6] mb-1.5"
                >
                  Course Code
                </label>
                <input
                  id="course-code-input"
                  type="text"
                  value={config.customCourseCode}
                  onChange={(e) => onConfigChange({ ...config, customCourseCode: e.target.value })}
                  placeholder="e.g. BIO 204"
                  maxLength={32}
                  disabled={isGenerating}
                  className="input-obsidian w-full px-3.5 py-2 text-sm font-mono rounded-md placeholder:font-sans disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="focus-notes-input"
                className="block text-xs font-medium text-[#C4BDD6] mb-1.5"
              >
                Focus Topics or Emphasis
              </label>
              <textarea
                id="focus-notes-input"
                rows={3}
                value={config.focusNotes}
                onChange={(e) => onConfigChange({ ...config, focusNotes: e.target.value })}
                placeholder="For example: Emphasize Chapters 3–5, derivations, and real-world case scenarios..."
                maxLength={800}
                disabled={isGenerating}
                className="input-obsidian w-full px-3.5 py-2.5 text-sm rounded-md resize-y disabled:opacity-60"
              />
            </div>
          </div>

          {/* Editorial visual anchor */}
          {!selectedFile && (
            <div className="hidden lg:block rounded-2xl overflow-hidden border border-violet-300/20 bg-[#0D0A18] aspect-[16/7] relative shadow-[0_20px_50px_-24px_rgba(124,58,237,0.4)]">
              {!imageFailed ? (
                <img
                  src={HERO_IMAGE_PATH}
                  alt="Organized university desk with crisp ruled examination sheets and study tools"
                  referrerPolicy="no-referrer"
                  onError={() => setImageFailed(true)}
                  className="w-full h-full object-cover object-center opacity-50 mix-blend-luminosity"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#1B1236] via-[#0C0A14] to-[#1E1038] flex items-center justify-center">
                  <FileText className="w-10 h-10 text-violet-400/50" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#09090E]/95 via-[#1C0F38]/45 to-transparent flex items-end p-6">
                <div className="grid grid-cols-3 gap-6 w-full text-white">
                  <div>
                    <p className="font-mono text-xs text-emerald-300 mb-0.5">Section I · Easy</p>
                    <p className="text-sm font-medium text-violet-50">Definitions &amp; core recall</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs text-amber-300 mb-0.5">Section II · Medium</p>
                    <p className="text-sm font-medium text-violet-50">Applied problem analysis</p>
                  </div>
                  <div>
                    <p className="font-mono text-xs text-rose-300 mb-0.5">Section III · Hard</p>
                    <p className="text-sm font-medium text-violet-50">Proofs &amp; cross-topic synthesis</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Zone: Exam Blueprint Configuration */}
        <aside className="lg:col-span-5 surface-panel rounded-2xl p-6 sm:p-7 space-y-7 lg:sticky lg:top-24">
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">
              Exam Blueprint
            </h2>
            <p className="text-sm text-[#A9A0C4] mt-1">
              Set how many questions to generate in each difficulty tier.
            </p>
          </div>

          {/* Difficulty Tier Steppers */}
          <div className="divide-y divide-violet-300/12 border-t border-b border-violet-300/12">
            {[
              {
                key: 'easyCount' as const,
                tier: 'I. Easy',
                subtitle: 'Remember & understand fundamentals',
                accent: 'text-emerald-300',
              },
              {
                key: 'mediumCount' as const,
                tier: 'II. Medium',
                subtitle: 'Apply methods & analyze scenarios',
                accent: 'text-amber-300',
              },
              {
                key: 'hardCount' as const,
                tier: 'III. Hard',
                subtitle: 'Evaluate trade-offs & synthesize concepts',
                accent: 'text-rose-300',
              },
            ].map((row) => {
              const value = config[row.key];
              return (
                <div key={row.key} className="py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <span className={`text-sm font-semibold ${row.accent}`}>{row.tier}</span>
                    <p className="text-xs text-[#948BB0] mt-0.5">{row.subtitle}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => adjustTier(row.key, -1)}
                      disabled={isGenerating || value === 0 || totalQuestions <= 1}
                      aria-label={`Decrease ${row.tier} questions`}
                      className="btn-ghost-dark w-8 h-8 rounded-md flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center font-mono text-sm font-semibold text-white tabular-nums">
                      {value}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustTier(row.key, 1)}
                      disabled={isGenerating || value >= 12 || totalQuestions >= 30}
                      aria-label={`Increase ${row.tier} questions`}
                      className="btn-ghost-dark w-8 h-8 rounded-md flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Progression Distribution Bar */}
          <div>
            <div className="flex items-center justify-between text-xs text-[#C4BDD6] mb-2">
              <span className="font-medium">Difficulty curve</span>
              <span className="font-mono tabular-nums text-violet-200">
                {totalQuestions} Q · ~{estPoints} pts · ~{estMinutes} min
              </span>
            </div>
            <div
              className="h-2.5 w-full rounded-full overflow-hidden bg-[#0C0A14] border border-violet-300/12 flex"
              role="img"
              aria-label={`Difficulty mix: ${easyPct}% Easy, ${mediumPct}% Medium, ${hardPct}% Hard`}
            >
              {easyPct > 0 && (
                <div
                  className="bg-emerald-400 transition-all duration-200"
                  style={{ width: `${easyPct}%` }}
                />
              )}
              {mediumPct > 0 && (
                <div
                  className="bg-amber-400 transition-all duration-200"
                  style={{ width: `${mediumPct}%` }}
                />
              )}
              {hardPct > 0 && (
                <div
                  className="bg-rose-400 transition-all duration-200"
                  style={{ width: `${hardPct}%` }}
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#948BB0] mt-1.5">
              <span>Easy {easyPct}%</span>
              <span>Medium {mediumPct}%</span>
              <span>Hard {hardPct}%</span>
            </div>
          </div>

          {/* Question Formats */}
          <div>
            <p className="text-xs font-medium text-[#C4BDD6] mb-2.5">Question Formats</p>
            <div className="space-y-2">
              {QUESTION_TYPE_OPTIONS.map((opt) => {
                const selected = config.questionTypes.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleType(opt.id)}
                    disabled={isGenerating}
                    aria-pressed={selected}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3 transition-all cursor-pointer disabled:opacity-60 ${
                      selected
                        ? 'border-violet-400/60 bg-violet-600/18 text-white shadow-[0_0_20px_-8px_rgba(139,92,246,0.65)]'
                        : 'border-violet-300/12 bg-[#0D0B15] text-[#B4ABCE] hover:border-violet-400/35'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium leading-tight">{opt.label}</p>
                      <p className="text-xs text-[#948BB0] mt-0.5">{opt.description}</p>
                    </div>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                        selected
                          ? 'bg-violet-600 border-violet-400 text-white'
                          : 'border-violet-300/30 bg-transparent'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visual Diagrams Toggle */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() =>
                onConfigChange({ ...config, includeDiagrams: !config.includeDiagrams })
              }
              disabled={isGenerating}
              aria-pressed={config.includeDiagrams}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3 transition-all cursor-pointer disabled:opacity-60 ${
                config.includeDiagrams
                  ? 'border-violet-400/60 bg-violet-600/18 text-white shadow-[0_0_20px_-8px_rgba(139,92,246,0.65)]'
                  : 'border-violet-300/12 bg-[#0D0B15] text-[#B4ABCE] hover:border-violet-400/35'
              }`}
            >
              <div>
                <p className="text-sm font-medium leading-tight">Include Diagrams When Helpful</p>
                <p className="text-xs text-[#948BB0] mt-0.5">
                  Auto-draws graphs, geometry, circuits, pathways, and flowcharts
                </p>
              </div>
              <span
                className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                  config.includeDiagrams
                    ? 'bg-violet-600 border-violet-400 text-white'
                    : 'border-violet-300/30 bg-transparent'
                }`}
              >
                {config.includeDiagrams && <Check className="w-3 h-3" />}
              </span>
            </button>
          </div>

          {/* Error Banner */}
          {activeError && (
            <div
              role="alert"
              className="p-3.5 rounded-md border border-rose-400/35 bg-rose-500/12 text-rose-200 text-xs leading-relaxed flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{activeError}</span>
            </div>
          )}

          {/* Primary Action */}
          <button
            type="button"
            onClick={onGenerate}
            disabled={!selectedFile || isGenerating}
            className="btn-violet w-full py-3 px-5 rounded-md text-sm font-semibold disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {generationStage || 'Generating Exam…'}
              </>
            ) : (
              <>
                Generate {totalQuestions} Exam {totalQuestions === 1 ? 'Question' : 'Questions'}
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          {!selectedFile && !isGenerating && (
            <p className="text-xs text-[#948BB0] text-center">
              Upload a course PDF on the left to enable generation.
            </p>
          )}

          {isGenerating && (
            <div className="space-y-2 pt-1">
              <div className="h-1.5 w-full bg-[#0C0A14] rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-violet-500 via-purple-400 to-fuchsia-400 rounded-full w-2/3 animate-pulse" />
              </div>
              <p className="text-xs text-[#948BB0] text-center">
                Reading full document and drafting rubrics. This usually takes 15–45 seconds.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
