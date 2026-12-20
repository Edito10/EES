import type { DifficultyTier, GeneratedExam, QuestionType } from '../types/exam';

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function difficultyLabel(tier: DifficultyTier): string {
  if (tier === 'easy') return 'Easy';
  if (tier === 'medium') return 'Medium';
  return 'Hard';
}

export function questionTypeLabel(type: QuestionType): string {
  if (type === 'mcq') return 'Multiple Choice';
  if (type === 'short_answer') return 'Short Answer';
  return 'Essay / Problem';
}

export function getTierStats(exam: GeneratedExam) {
  const counts = { easy: 0, medium: 0, hard: 0 };
  const points = { easy: 0, medium: 0, hard: 0 };
  for (const q of exam.questions) {
    counts[q.difficulty] += 1;
    points[q.difficulty] += q.points;
  }
  const totalQuestions = exam.questions.length;
  const totalPoints = points.easy + points.medium + points.hard;
  return { counts, points, totalQuestions, totalPoints };
}

export function exportExamToMarkdown(exam: GeneratedExam, includeKey: boolean): string {
  const { totalPoints } = getTierStats(exam);
  const lines: string[] = [
    `# ${exam.examTitle}`,
    `**Course:** ${exam.courseCode} · **Source:** ${exam.sourceFileName} · **Total Points:** ${totalPoints} · **Time:** ~${exam.estimatedMinutes} min`,
    '',
    exam.subjectSummary,
    '',
  ];

  const tiers: Array<{ key: DifficultyTier; heading: string }> = [
    { key: 'easy', heading: 'Section I — Easy (Foundational Recall)' },
    { key: 'medium', heading: 'Section II — Medium (Applied Analysis)' },
    { key: 'hard', heading: 'Section III — Hard (Synthesis & Evaluation)' },
  ];

  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  for (const tier of tiers) {
    const qs = exam.questions.filter((q) => q.difficulty === tier.key);
    if (qs.length === 0) continue;
    lines.push(`## ${tier.heading}`, '');
    for (const q of qs) {
      lines.push(
        `### Question ${q.order} (${q.points} pts · ${questionTypeLabel(q.type)} · ${q.bloomLevel})`,
      );
      lines.push(q.prompt, '');
      if (q.diagram) {
        lines.push(`> *Figure Q${q.order}: ${q.diagram.caption}* (diagram included in EDWARDS ESCALE print/JSON export)`, '');
      }
      if (q.type === 'mcq' && q.options.length > 0) {
        q.options.forEach((opt, i) => {
          lines.push(`- **${letters[i] ?? i + 1}.** ${opt}`);
        });
        lines.push('');
      } else {
        lines.push('_Answer space:_', '', '', '');
      }
      if (includeKey) {
        lines.push(`> **Answer:** ${q.correctAnswer}`);
        lines.push(`> **Explanation:** ${q.explanation}`);
        if (q.rubric.length > 0) {
          lines.push(`> **Grading Rubric:** ${q.rubric.join(' | ')}`);
        }
        lines.push(`> **Source:** ${q.sourceHint}`, '');
      }
    }
  }

  return lines.join('\n');
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'exam';
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadExamMarkdown(exam: GeneratedExam, includeKey: boolean) {
  const suffix = includeKey ? '-with-key' : '-questions';
  triggerDownload(
    exportExamToMarkdown(exam, includeKey),
    `${slugify(exam.examTitle)}${suffix}.md`,
    'text/markdown;charset=utf-8',
  );
}

export function downloadExamJson(exam: GeneratedExam) {
  triggerDownload(
    JSON.stringify(exam, null, 2),
    `${slugify(exam.examTitle)}.json`,
    'application/json;charset=utf-8',
  );
}
