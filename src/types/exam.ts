export type DifficultyTier = 'easy' | 'medium' | 'hard';

export type QuestionType = 'mcq' | 'short_answer' | 'essay';

export interface QuestionDiagram {
  svg: string;
  caption: string;
  alt: string;
}

export interface ExamQuestion {
  id: string;
  order: number;
  difficulty: DifficultyTier;
  bloomLevel: string;
  type: QuestionType;
  points: number;
  topic: string;
  sourceHint: string;
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  rubric: string[];
  diagram?: QuestionDiagram;
}

export interface TierBreakdown {
  earned: number;
  total: number;
  count: number;
  correct: number;
}

export interface PracticeResult {
  completedAt: string;
  earnedPoints: number;
  totalPoints: number;
  percentage: number;
  byTier: {
    easy: TierBreakdown;
    medium: TierBreakdown;
    hard: TierBreakdown;
  };
  missedIds: string[];
}

export interface TestAttemptRecord extends PracticeResult {
  id: string;
  ownerId: string;
  examId: string;
  examTitle: string;
  courseCode: string;
  filterTier: 'all' | 'easy' | 'medium' | 'hard' | 'missed';
  elapsedSeconds: number;
}

export interface GeneratedExam {
  id: string;
  ownerId?: string;
  examTitle: string;
  courseCode: string;
  sourceFileName: string;
  sourceFileSizeBytes: number;
  createdAt: string;
  subjectSummary: string;
  estimatedMinutes: number;
  topicsCovered: string[];
  questions: ExamQuestion[];
  lastScorePercentage?: number;
  lastPracticedAt?: string;
  lastPractice?: PracticeResult;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  authMethod: 'google' | 'email_key';
  accessKeyEnabled: boolean;
  accessKeyHint: string;
  accessKeyHash: string;
  accessKeyUpdatedAt?: string;
  requireKeyOnOpen: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExamConfig {
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  questionTypes: QuestionType[];
  focusNotes: string;
  customTitle: string;
  customCourseCode: string;
  includeDiagrams: boolean;
}

export interface AnswerEvaluation {
  score: number;
  maxPoints: number;
  verdict: 'full' | 'partial' | 'needs_review';
  feedback: string;
  strengths: string[];
  missingPoints: string[];
  transcribedAnswer?: string;
}

export interface ExplainMessage {
  role: 'user' | 'assistant';
  text: string;
}

export type AppView = 'generate' | 'paper' | 'practice' | 'dashboard' | 'library';
