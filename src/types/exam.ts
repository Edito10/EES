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

export type AuthMethod = 'google' | 'email_key' | 'special_login';
export type AccountStatus = 'active' | 'suspended';
export type AccountTier = 'standard' | 'vip' | 'student' | 'reviewer';
export type SpecialLoginRole = 'vip' | 'student' | 'reviewer';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  authMethod: AuthMethod;
  accessKeyEnabled: boolean;
  accessKeyHint: string;
  accessKeyHash: string;
  accessKeyUpdatedAt?: string;
  requireKeyOnOpen: boolean;
  status?: AccountStatus;
  accountTier?: AccountTier;
  specialLoginHash?: string;
  specialLoginLabel?: string;
  lastLoginAt?: string;
  loginCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminRoleRecord {
  uid: string;
  email: string;
  displayName: string;
  grantedByUid: string;
  createdAt: string;
}

export interface SpecialLoginRecord {
  codeHash: string;
  codeHint: string;
  label: string;
  assignedEmail: string;
  roleGranted: SpecialLoginRole;
  maxUses: number;
  usedCount: number;
  status: 'active' | 'revoked';
  expiresAt?: string;
  notes: string;
  createdByUid: string;
  lastUsedAt?: string;
  lastUsedByUid?: string;
  lastUsedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SpecialLoginRedemptionRecord {
  uid: string;
  email: string;
  displayName: string;
  codeHash: string;
  label: string;
  roleGranted: SpecialLoginRole;
  redeemedAt: string;
}

export interface LoginEventRecord {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  authMethod: AuthMethod;
  specialLoginHint: string;
  deviceSummary: string;
  createdAt: string;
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

export type AppView = 'generate' | 'paper' | 'practice' | 'dashboard' | 'library' | 'owner';

export type AdminView = 'overview' | 'users' | 'special' | 'logins' | 'content' | 'database';
