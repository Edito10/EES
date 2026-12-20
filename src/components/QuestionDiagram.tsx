import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Maximize2, RefreshCw, Trash2, X } from 'lucide-react';
import type { QuestionDiagram as QuestionDiagramData } from '../types/exam';

interface QuestionDiagramProps {
  questionOrder: number;
  diagram: QuestionDiagramData;
  isBusy?: boolean;
  onRegenerate?: () => void;
  onRemove?: () => void;
  compact?: boolean;
}

export function QuestionDiagram({
  questionOrder,
  diagram,
  isBusy = false,
  onRegenerate,
  onRemove,
  compact = false,
}: QuestionDiagramProps) {
  const [expanded, setExpanded] = useState(false);

  const dataUri = useMemo(() => {
    const svg = (diagram.svg || '').trim();
    if (!svg.startsWith('<svg') && !svg.toLowerCase().startsWith('<svg')) {
      return '';
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [diagram.svg]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded]);

  const handleDownload = () => {
    const blob = new Blob([diagram.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `edwards-escale-figure-q${questionOrder}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!dataUri) return null;

  return (
    <>
      <figure
        className={`rounded-xl overflow-hidden border border-violet-300/25 bg-[#F8F6FD] shadow-[0_14px_34px_-22px_rgba(124,58,237,0.45)] print:border-slate-300 print:shadow-none print:bg-white break-inside-avoid ${
          compact ? 'max-w-lg' : 'max-w-2xl'
        }`}
      >
        <div className="relative bg-[#F8F6FD] print:bg-white">
          <img
            src={dataUri}
            alt={diagram.alt || diagram.caption || `Diagram for question ${questionOrder}`}
            referrerPolicy="no-referrer"
            onClick={() => setExpanded(true)}
            className="w-full h-auto block cursor-zoom-in select-none"
          />
          {isBusy && (
            <div className="absolute inset-0 bg-[#140F24]/65 backdrop-blur-[2px] flex items-center justify-center gap-2 text-xs font-medium text-white print:hidden">
              <Loader2 className="w-4 h-4 animate-spin text-violet-300" />
              Redrawing diagram…
            </div>
          )}
        </div>

        <figcaption className="px-3.5 py-2.5 bg-[#EFEAF8] border-t border-violet-900/10 flex flex-wrap items-center justify-between gap-2 text-xs text-[#2B2440] print:bg-slate-50 print:border-slate-200 print:text-slate-700">
          <span className="leading-snug flex-1 min-w-[160px]">
            <strong className="font-mono font-semibold text-violet-900 print:text-slate-900">
              Figure Q{questionOrder}.
            </strong>{' '}
            {diagram.caption}
          </span>

          <div className="flex items-center gap-1 shrink-0 print:hidden">
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label={`Expand diagram for question ${questionOrder}`}
              title="Expand"
              className="p-1.5 rounded text-violet-900/75 hover:text-violet-950 hover:bg-violet-900/10 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleDownload}
              aria-label={`Download diagram SVG for question ${questionOrder}`}
              title="Download SVG"
              className="p-1.5 rounded text-violet-900/75 hover:text-violet-950 hover:bg-violet-900/10 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            {onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                disabled={isBusy}
                aria-label={`Regenerate diagram for question ${questionOrder}`}
                title="Redraw diagram"
                className="p-1.5 rounded text-violet-900/75 hover:text-violet-950 hover:bg-violet-900/10 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
              </button>
            )}

            {onRemove && (
              <button
                type="button"
                onClick={onRemove}
                disabled={isBusy}
                aria-label={`Remove diagram for question ${questionOrder}`}
                title="Remove diagram"
                className="p-1.5 rounded text-rose-700/75 hover:text-rose-900 hover:bg-rose-500/15 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </figcaption>
      </figure>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Enlarged diagram for question ${questionOrder}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm p-4 sm:p-8 flex items-center justify-center print:hidden"
          onClick={() => setExpanded(false)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl overflow-hidden border border-violet-300/35 bg-[#F8F6FD] shadow-[0_30px_80px_rgba(0,0,0,0.85)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#141022] border-b border-violet-300/20 flex items-center justify-between gap-4 text-white">
              <p className="text-xs sm:text-sm font-medium truncate">
                <span className="font-mono text-violet-300 mr-2">Figure Q{questionOrder}</span>
                {diagram.caption}
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleDownload}
                  className="btn-ghost-dark inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  SVG
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Close diagram preview"
                  className="p-1.5 rounded text-[#C4BDD6] hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-3 sm:p-5 bg-[#F8F6FD]">
              <img
                src={dataUri}
                alt={diagram.alt || diagram.caption}
                referrerPolicy="no-referrer"
                className="w-full h-auto block max-h-[75vh] object-contain mx-auto"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
