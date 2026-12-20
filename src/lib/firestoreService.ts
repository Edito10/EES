import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  ExamQuestion,
  GeneratedExam,
  PracticeResult,
  TestAttemptRecord,
  UserProfile,
} from '../types/exam';

function timestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120) || `id-${Date.now()}`;
}

function clampString(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

// --- User Profile ---

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, 'users', safeUid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: String(d.uid),
      displayName: String(d.displayName ?? ''),
      email: String(d.email ?? ''),
      authMethod: d.authMethod === 'email_key' ? 'email_key' : 'google',
      accessKeyEnabled: Boolean(d.accessKeyEnabled),
      accessKeyHint: String(d.accessKeyHint ?? ''),
      accessKeyHash: String(d.accessKeyHash ?? ''),
      accessKeyUpdatedAt: d.accessKeyUpdatedAt ? timestampToIso(d.accessKeyUpdatedAt) : undefined,
      requireKeyOnOpen: Boolean(d.requireKeyOnOpen),
      createdAt: timestampToIso(d.createdAt),
      updatedAt: timestampToIso(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserProfile(input: {
  uid: string;
  displayName: string;
  email: string;
  authMethod: 'google' | 'email_key';
  accessKeyEnabled: boolean;
  accessKeyHint: string;
  accessKeyHash: string;
  requireKeyOnOpen: boolean;
}): Promise<void> {
  const safeUid = sanitizeId(input.uid);
  const path = `users/${safeUid}`;
  try {
    await setDoc(doc(db, 'users', safeUid), {
      uid: safeUid,
      displayName: clampString(input.displayName, 80),
      email: clampString(input.email, 160),
      authMethod: input.authMethod,
      accessKeyEnabled: input.accessKeyEnabled,
      accessKeyHint: clampString(input.accessKeyHint, 24),
      accessKeyHash: clampString(input.accessKeyHash, 128),
      accessKeyUpdatedAt: serverTimestamp(),
      requireKeyOnOpen: input.requireKeyOnOpen,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserAccessKey(input: {
  uid: string;
  accessKeyEnabled: boolean;
  accessKeyHint: string;
  accessKeyHash: string;
  requireKeyOnOpen: boolean;
}): Promise<void> {
  const safeUid = sanitizeId(input.uid);
  const path = `users/${safeUid}`;
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      accessKeyEnabled: input.accessKeyEnabled,
      accessKeyHint: clampString(input.accessKeyHint, 24),
      accessKeyHash: clampString(input.accessKeyHash, 128),
      accessKeyUpdatedAt: serverTimestamp(),
      requireKeyOnOpen: input.requireKeyOnOpen,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserDisplayName(uid: string, displayName: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      displayName: clampString(displayName, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Exams ---

export async function fetchUserExams(uid: string): Promise<GeneratedExam[]> {
  const safeUid = sanitizeId(uid);
  const path = 'exams';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', safeUid),
      limit(50),
    );
    const snap = await getDocs(q);
    const exams = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        ownerId: String(d.ownerId),
        examTitle: String(d.examTitle ?? 'Untitled Exam'),
        courseCode: String(d.courseCode ?? 'COURSE'),
        sourceFileName: String(d.sourceFileName ?? 'course.pdf'),
        sourceFileSizeBytes: Number(d.sourceFileSizeBytes ?? 0),
        createdAt: timestampToIso(d.createdAt),
        subjectSummary: String(d.subjectSummary ?? ''),
        estimatedMinutes: Number(d.estimatedMinutes ?? 30),
        topicsCovered: Array.isArray(d.topicsCovered) ? d.topicsCovered.map(String) : [],
        questions: Array.isArray(d.questions) ? d.questions : [],
        lastScorePercentage:
          typeof d.lastScorePercentage === 'number' ? d.lastScorePercentage : undefined,
        lastPracticedAt: d.lastPracticedAt ? timestampToIso(d.lastPracticedAt) : undefined,
      };
    });
    return exams.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function sanitizeQuestionForFirestore(q: ExamQuestion, idx: number) {
  const base = {
    id: sanitizeId(q.id || `q-${idx + 1}`),
    order: idx + 1,
    difficulty: q.difficulty,
    bloomLevel: clampString(q.bloomLevel, 40),
    type: q.type,
    points: Math.max(1, Math.min(100, Number(q.points) || 1)),
    topic: clampString(q.topic, 100),
    sourceHint: clampString(q.sourceHint, 140),
    prompt: clampString(q.prompt, 2000),
    options: Array.isArray(q.options) ? q.options.slice(0, 6).map((o) => clampString(o, 500)) : [],
    correctAnswer: clampString(q.correctAnswer, 3000),
    explanation: clampString(q.explanation, 2500),
    rubric: Array.isArray(q.rubric) ? q.rubric.slice(0, 8).map((r) => clampString(r, 400)) : [],
  };
  if (q.diagram && typeof q.diagram.svg === 'string' && q.diagram.svg.trim().length > 0) {
    return {
      ...base,
      diagram: {
        svg: q.diagram.svg.trim().slice(0, 25000),
        caption: clampString(q.diagram.caption, 220),
        alt: clampString(q.diagram.alt, 200),
      },
    };
  }
  return base;
}

export async function saveExamToFirestore(uid: string, exam: GeneratedExam): Promise<GeneratedExam> {
  const safeUid = sanitizeId(uid);
  const examId = sanitizeId(exam.id);
  const path = `exams/${examId}`;

  const easyCount = exam.questions.filter((q) => q.difficulty === 'easy').length;
  const mediumCount = exam.questions.filter((q) => q.difficulty === 'medium').length;
  const hardCount = exam.questions.filter((q) => q.difficulty === 'hard').length;
  const totalPoints = Math.max(1, exam.questions.reduce((sum, q) => sum + (q.points || 0), 0));

  const boundedQuestions = exam.questions.slice(0, 35).map((q, idx) =>
    sanitizeQuestionForFirestore(q, idx),
  );

  try {
    await setDoc(doc(db, 'exams', examId), {
      ownerId: safeUid,
      examTitle: clampString(exam.examTitle, 180) || 'Untitled Exam',
      courseCode: clampString(exam.courseCode, 40) || 'COURSE',
      sourceFileName: clampString(exam.sourceFileName, 200) || 'course.pdf',
      sourceFileSizeBytes: Math.max(0, Math.min(20000000, Number(exam.sourceFileSizeBytes) || 0)),
      subjectSummary: clampString(exam.subjectSummary, 800),
      estimatedMinutes: Math.max(1, Math.min(300, Number(exam.estimatedMinutes) || 20)),
      topicsCovered: (exam.topicsCovered || []).slice(0, 15).map((t) => clampString(t, 80)).filter(Boolean),
      questions: boundedQuestions,
      questionCount: boundedQuestions.length,
      totalPoints,
      easyCount,
      mediumCount,
      hardCount,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      ...exam,
      id: examId,
      ownerId: safeUid,
      questions: boundedQuestions,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExamQuestionsInFirestore(
  examId: string,
  questions: ExamQuestion[],
): Promise<void> {
  const safeId = sanitizeId(examId);
  const path = `exams/${safeId}`;
  const boundedQuestions = questions.slice(0, 35).map((q, idx) =>
    sanitizeQuestionForFirestore(q, idx),
  );
  try {
    await updateDoc(doc(db, 'exams', safeId), {
      questions: boundedQuestions,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExamFromFirestore(examId: string): Promise<void> {
  const safeId = sanitizeId(examId);
  const path = `exams/${safeId}`;
  try {
    await deleteDoc(doc(db, 'exams', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Test Attempts (Score History for Dashboard) ---

export async function fetchUserAttempts(uid: string): Promise<TestAttemptRecord[]> {
  const safeUid = sanitizeId(uid);
  const path = 'testAttempts';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', safeUid),
      limit(100),
    );
    const snap = await getDocs(q);
    const records = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        ownerId: String(d.ownerId),
        examId: String(d.examId),
        examTitle: String(d.examTitle ?? ''),
        courseCode: String(d.courseCode ?? 'COURSE'),
        filterTier: d.filterTier ?? 'all',
        earnedPoints: Number(d.earnedPoints ?? 0),
        totalPoints: Number(d.totalPoints ?? 1),
        percentage: Number(d.percentage ?? 0),
        elapsedSeconds: Number(d.elapsedSeconds ?? 0),
        byTier: {
          easy: {
            earned: Number(d.easyEarned ?? 0),
            total: Number(d.easyTotal ?? 0),
            count: Number(d.easyCount ?? 0),
            correct: Number(d.easyCorrect ?? 0),
          },
          medium: {
            earned: Number(d.mediumEarned ?? 0),
            total: Number(d.mediumTotal ?? 0),
            count: Number(d.mediumCount ?? 0),
            correct: Number(d.mediumCorrect ?? 0),
          },
          hard: {
            earned: Number(d.hardEarned ?? 0),
            total: Number(d.hardTotal ?? 0),
            count: Number(d.hardCount ?? 0),
            correct: Number(d.hardCorrect ?? 0),
          },
        },
        missedIds: Array.isArray(d.missedIds) ? d.missedIds.map(String) : [],
        completedAt: timestampToIso(d.completedAt),
      };
    });
    return records.sort(
      (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordTestAttempt(input: {
  uid: string;
  exam: GeneratedExam;
  filterTier: 'all' | 'easy' | 'medium' | 'hard' | 'missed';
  result: PracticeResult;
  elapsedSeconds: number;
}): Promise<TestAttemptRecord> {
  const safeUid = sanitizeId(input.uid);
  const safeExamId = sanitizeId(input.exam.id);
  const attemptId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `testAttempts/${attemptId}`;

  try {
    await setDoc(doc(db, 'testAttempts', attemptId), {
      ownerId: safeUid,
      examId: safeExamId,
      examTitle: clampString(input.exam.examTitle, 180) || 'Untitled Exam',
      courseCode: clampString(input.exam.courseCode, 40) || 'COURSE',
      filterTier: input.filterTier,
      earnedPoints: Math.max(0, Number(input.result.earnedPoints) || 0),
      totalPoints: Math.max(1, Number(input.result.totalPoints) || 1),
      percentage: Math.max(0, Math.min(100, Number(input.result.percentage) || 0)),
      elapsedSeconds: Math.max(0, Math.min(86400, Math.round(input.elapsedSeconds))),
      easyEarned: Number(input.result.byTier.easy.earned) || 0,
      easyTotal: Number(input.result.byTier.easy.total) || 0,
      easyCount: Number(input.result.byTier.easy.count) || 0,
      easyCorrect: Number(input.result.byTier.easy.correct) || 0,
      mediumEarned: Number(input.result.byTier.medium.earned) || 0,
      mediumTotal: Number(input.result.byTier.medium.total) || 0,
      mediumCount: Number(input.result.byTier.medium.count) || 0,
      mediumCorrect: Number(input.result.byTier.medium.correct) || 0,
      hardEarned: Number(input.result.byTier.hard.earned) || 0,
      hardTotal: Number(input.result.byTier.hard.total) || 0,
      hardCount: Number(input.result.byTier.hard.count) || 0,
      hardCorrect: Number(input.result.byTier.hard.correct) || 0,
      missedIds: (input.result.missedIds || []).slice(0, 35).map((id) => String(id)),
      completedAt: serverTimestamp(),
    });

    // Update summary fields on parent exam doc if full exam taken
    if (input.filterTier === 'all') {
      await updateDoc(doc(db, 'exams', safeExamId), {
        lastScorePercentage: Math.max(0, Math.min(100, Number(input.result.percentage) || 0)),
        lastPracticedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      id: attemptId,
      ownerId: safeUid,
      examId: safeExamId,
      examTitle: input.exam.examTitle,
      courseCode: input.exam.courseCode,
      filterTier: input.filterTier,
      earnedPoints: input.result.earnedPoints,
      totalPoints: input.result.totalPoints,
      percentage: input.result.percentage,
      elapsedSeconds: Math.round(input.elapsedSeconds),
      byTier: input.result.byTier,
      missedIds: input.result.missedIds,
      completedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTestAttempt(attemptId: string): Promise<void> {
  const safeId = sanitizeId(attemptId);
  const path = `testAttempts/${safeId}`;
  try {
    await deleteDoc(doc(db, 'testAttempts', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
