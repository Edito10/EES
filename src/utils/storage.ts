import type { GeneratedExam } from '../types/exam';

const STORAGE_KEY = 'examscale_library_v1';
const MAX_SAVED_EXAMS = 25;

export function loadLibrary(): GeneratedExam[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GeneratedExam =>
        item &&
        typeof item.id === 'string' &&
        typeof item.examTitle === 'string' &&
        Array.isArray(item.questions),
    );
  } catch {
    return [];
  }
}

export function saveLibrary(exams: GeneratedExam[]): void {
  try {
    const trimmed = exams.slice(0, MAX_SAVED_EXAMS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors silently so UI stays responsive
  }
}

export function upsertExamInLibrary(exam: GeneratedExam): GeneratedExam[] {
  const current = loadLibrary();
  const next = [exam, ...current.filter((item) => item.id !== exam.id)].slice(0, MAX_SAVED_EXAMS);
  saveLibrary(next);
  return next;
}

export function deleteExamFromLibrary(examId: string): GeneratedExam[] {
  const next = loadLibrary().filter((item) => item.id !== examId);
  saveLibrary(next);
  return next;
}
