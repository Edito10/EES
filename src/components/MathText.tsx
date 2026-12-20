import { useMemo } from 'react';
import katex from 'katex';

interface MathTextProps {
  text: string;
  className?: string;
}

type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'inline'; value: string }
  | { kind: 'display'; value: string };

/**
 * Splits text into plain prose, inline math ($...$ or \(...\)), and display math ($$...$$ or \[...\]).
 * Avoids treating standalone currency amounts like "$50" or "$5 and $10" as math.
 */
function parseMathSegments(input: string): Segment[] {
  const segments: Segment[] = [];
  // Matches:
  // 1) $$...$$ (display)
  // 2) \[...\] (display)
  // 3) \(...\) (inline)
  // 4) $...$ (inline, not preceded/followed by $, no leading/trailing space right inside $, doesn't span bare digits-only)
  const regex =
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\|\$)\$(?!\s)((?:\\.|[^$\\])+?)(?<!\s)\$(?!\$|\d)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', value: input.slice(lastIndex, match.index) });
    }

    if (match[1] !== undefined) {
      segments.push({ kind: 'display', value: match[1].trim() });
    } else if (match[2] !== undefined) {
      segments.push({ kind: 'display', value: match[2].trim() });
    } else if (match[3] !== undefined) {
      segments.push({ kind: 'inline', value: match[3].trim() });
    } else if (match[4] !== undefined) {
      const candidate = match[4].trim();
      // Guard against accidental currency pairs like "$5 to $10"
      const looksLikeCurrency = /^\d[\d,.]*(\s|$)/.test(candidate) && !/[=+\-*/^_\\<>∫∑∏√πθαβγ]/.test(candidate);
      if (looksLikeCurrency) {
        segments.push({ kind: 'text', value: match[0] });
      } else {
        segments.push({ kind: 'inline', value: candidate });
      }
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({ kind: 'text', value: input.slice(lastIndex) });
  }

  return segments;
}

function renderLatex(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false, // Prevents any unsafe commands or links
      output: 'htmlAndMathml',
    });
  } catch {
    return '';
  }
}

export function MathText({ text, className = '' }: MathTextProps) {
  const segments = useMemo(() => parseMathSegments(text ?? ''), [text]);

  if (!text) return null;

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <span key={idx}>{seg.value}</span>;
        }
        const html = renderLatex(seg.value, seg.kind === 'display');
        if (!html) {
          return <span key={idx}>{seg.value}</span>;
        }
        if (seg.kind === 'display') {
          return (
            <span
              key={idx}
              className="block my-3 overflow-x-auto py-1 text-center katex-display-block"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        return (
          <span
            key={idx}
            className="katex-inline-wrap"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
}
