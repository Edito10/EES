import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  getDeviceSummary,
  getSpecialCodeHint,
  hashSpecialLoginCode,
  normalizeSpecialCode,
  PRIMARY_OWNER_EMAIL,
} from './accessKey';
import type {
  AccountStatus,
  AccountTier,
  AdminRoleRecord,
  AuthMethod,
  ExamQuestion,
  GeneratedExam,
  LoginEventRecord,
  PracticeResult,
  SpecialLoginRecord,
  SpecialLoginRedemptionRecord,
  SpecialLoginRole,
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

function mapUserProfile(d: Record<string, unknown>, fallbackId?: string): UserProfile {
  const authMethod: AuthMethod =
    d.authMethod === 'email_key' || d.authMethod === 'special_login' ? d.authMethod : 'google';
  const status: AccountStatus = d.status === 'suspended' ? 'suspended' : 'active';
  const accountTier: AccountTier =
    d.accountTier === 'vip' || d.accountTier === 'student' || d.accountTier === 'reviewer'
      ? d.accountTier
      : 'standard';

  return {
    uid: String(d.uid ?? fallbackId ?? ''),
    displayName: String(d.displayName ?? ''),
    email: String(d.email ?? ''),
    authMethod,
    accessKeyEnabled: Boolean(d.accessKeyEnabled),
    accessKeyHint: String(d.accessKeyHint ?? ''),
    accessKeyHash: String(d.accessKeyHash ?? ''),
    accessKeyUpdatedAt: d.accessKeyUpdatedAt ? timestampToIso(d.accessKeyUpdatedAt) : undefined,
    requireKeyOnOpen: Boolean(d.requireKeyOnOpen),
    status,
    accountTier,
    specialLoginHash: typeof d.specialLoginHash === 'string' ? d.specialLoginHash : '',
    specialLoginLabel: typeof d.specialLoginLabel === 'string' ? d.specialLoginLabel : '',
    lastLoginAt: d.lastLoginAt ? timestampToIso(d.lastLoginAt) : undefined,
    loginCount: typeof d.loginCount === 'number' ? d.loginCount : undefined,
    createdAt: timestampToIso(d.createdAt),
    updatedAt: timestampToIso(d.updatedAt),
  };
}

function mapExam(docId: string, d: Record<string, unknown>): GeneratedExam {
  return {
    id: docId,
    ownerId: String(d.ownerId ?? ''),
    examTitle: String(d.examTitle ?? 'Untitled Exam'),
    courseCode: String(d.courseCode ?? 'COURSE'),
    sourceFileName: String(d.sourceFileName ?? 'course.pdf'),
    sourceFileSizeBytes: Number(d.sourceFileSizeBytes ?? 0),
    createdAt: timestampToIso(d.createdAt),
    subjectSummary: String(d.subjectSummary ?? ''),
    estimatedMinutes: Number(d.estimatedMinutes ?? 30),
    topicsCovered: Array.isArray(d.topicsCovered) ? d.topicsCovered.map(String) : [],
    questions: Array.isArray(d.questions) ? (d.questions as ExamQuestion[]) : [],
    lastScorePercentage:
      typeof d.lastScorePercentage === 'number' ? d.lastScorePercentage : undefined,
    lastPracticedAt: d.lastPracticedAt ? timestampToIso(d.lastPracticedAt) : undefined,
  };
}

function mapAttempt(docId: string, d: Record<string, unknown>): TestAttemptRecord {
  return {
    id: docId,
    ownerId: String(d.ownerId ?? ''),
    examId: String(d.examId ?? ''),
    examTitle: String(d.examTitle ?? ''),
    courseCode: String(d.courseCode ?? 'COURSE'),
    filterTier: (d.filterTier as TestAttemptRecord['filterTier']) ?? 'all',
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
}

function mapSpecialLogin(docId: string, d: Record<string, unknown>): SpecialLoginRecord {
  const role: SpecialLoginRole =
    d.roleGranted === 'vip' || d.roleGranted === 'reviewer' ? d.roleGranted : 'student';
  return {
    codeHash: String(d.codeHash ?? docId),
    codeHint: String(d.codeHint ?? ''),
    label: String(d.label ?? ''),
    assignedEmail: String(d.assignedEmail ?? ''),
    roleGranted: role,
    maxUses: Number(d.maxUses ?? 1),
    usedCount: Number(d.usedCount ?? 0),
    status: d.status === 'revoked' ? 'revoked' : 'active',
    expiresAt: d.expiresAt ? timestampToIso(d.expiresAt) : undefined,
    notes: String(d.notes ?? ''),
    createdByUid: String(d.createdByUid ?? ''),
    lastUsedAt: d.lastUsedAt ? timestampToIso(d.lastUsedAt) : undefined,
    lastUsedByUid: typeof d.lastUsedByUid === 'string' ? d.lastUsedByUid : undefined,
    lastUsedByEmail: typeof d.lastUsedByEmail === 'string' ? d.lastUsedByEmail : undefined,
    createdAt: timestampToIso(d.createdAt),
    updatedAt: timestampToIso(d.updatedAt),
  };
}

// --- Admin / Owner Verification ---

export async function checkIsAdminUser(input: {
  uid: string;
  email?: string | null;
  emailVerified?: boolean;
}): Promise<boolean> {
  if (input.emailVerified && input.email?.toLowerCase() === PRIMARY_OWNER_EMAIL.toLowerCase()) {
    return true;
  }
  const safeUid = sanitizeId(input.uid);
  try {
    const snap = await getDoc(doc(db, 'admins', safeUid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchAllAdmins(): Promise<AdminRoleRecord[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        uid: String(d.uid ?? docSnap.id),
        email: String(d.email ?? ''),
        displayName: String(d.displayName ?? ''),
        grantedByUid: String(d.grantedByUid ?? ''),
        createdAt: timestampToIso(d.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function grantCoAdminRole(input: {
  targetUid: string;
  targetEmail: string;
  targetDisplayName: string;
  grantedByUid: string;
}): Promise<void> {
  const safeTarget = sanitizeId(input.targetUid);
  const path = `admins/${safeTarget}`;
  try {
    await setDoc(doc(db, 'admins', safeTarget), {
      uid: safeTarget,
      email: clampString(input.targetEmail.toLowerCase(), 160),
      displayName: clampString(input.targetDisplayName, 80),
      grantedByUid: sanitizeId(input.grantedByUid),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeCoAdminRole(targetUid: string): Promise<void> {
  const safeTarget = sanitizeId(targetUid);
  const path = `admins/${safeTarget}`;
  try {
    await deleteDoc(doc(db, 'admins', safeTarget));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- User Profile ---

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  try {
    const snap = await getDoc(doc(db, 'users', safeUid));
    if (!snap.exists()) return null;
    return mapUserProfile(snap.data() as Record<string, unknown>, snap.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserProfile(input: {
  uid: string;
  displayName: string;
  email: string;
  authMethod: AuthMethod;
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
      email: clampString(input.email.toLowerCase(), 160),
      authMethod: input.authMethod,
      accessKeyEnabled: input.accessKeyEnabled,
      accessKeyHint: clampString(input.accessKeyHint, 24),
      accessKeyHash: clampString(input.accessKeyHash, 128),
      accessKeyUpdatedAt: serverTimestamp(),
      requireKeyOnOpen: input.requireKeyOnOpen,
      status: 'active',
      accountTier: 'standard',
      specialLoginHash: '',
      specialLoginLabel: '',
      lastLoginAt: serverTimestamp(),
      loginCount: 1,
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

/** Records a sign-in audit event and increments the user's login counter safely. */
export async function recordUserLoginActivity(input: {
  uid: string;
  email: string;
  displayName: string;
  authMethod: AuthMethod;
  specialLoginHint?: string;
  bumpProfileCounter?: boolean;
}): Promise<void> {
  const safeUid = sanitizeId(input.uid);
  const eventId = `lgn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await setDoc(doc(db, 'loginEvents', eventId), {
      uid: safeUid,
      email: clampString(input.email.toLowerCase(), 160),
      displayName: clampString(input.displayName, 80),
      authMethod: input.authMethod,
      specialLoginHint: clampString(input.specialLoginHint || '', 32),
      deviceSummary: getDeviceSummary(),
      createdAt: serverTimestamp(),
    });

    if (input.bumpProfileCounter !== false) {
      const userSnap = await getDoc(doc(db, 'users', safeUid));
      if (userSnap.exists()) {
        const currentCount =
          typeof userSnap.data().loginCount === 'number' ? userSnap.data().loginCount : 0;
        await updateDoc(doc(db, 'users', safeUid), {
          lastLoginAt: serverTimestamp(),
          loginCount: currentCount + 1,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    // Non-fatal: never block user access if audit counter fails
    console.warn('Login activity logging skipped:', err);
  }
}

// --- Owner / Admin Directory & Moderation ---

export async function fetchAllUsersForOwner(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(250)));
    const users = snap.docs.map((docSnap) =>
      mapUserProfile(docSnap.data() as Record<string, unknown>, docSnap.id),
    );
    return users.sort((a, b) => {
      const aTime = new Date(a.lastLoginAt || a.createdAt).getTime();
      const bTime = new Date(b.lastLoginAt || b.createdAt).getTime();
      return bTime - aTime;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserByOwner(input: {
  uid: string;
  status: AccountStatus;
  accountTier: AccountTier;
  specialLoginHash?: string;
  specialLoginLabel?: string;
}): Promise<void> {
  const safeUid = sanitizeId(input.uid);
  const path = `users/${safeUid}`;
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      status: input.status,
      accountTier: input.accountTier,
      specialLoginHash: clampString(input.specialLoginHash ?? '', 64),
      specialLoginLabel: clampString(input.specialLoginLabel ?? '', 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserProfileByOwner(uid: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllLoginEventsForOwner(): Promise<LoginEventRecord[]> {
  const path = 'loginEvents';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    const events = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        uid: String(d.uid ?? ''),
        email: String(d.email ?? ''),
        displayName: String(d.displayName ?? ''),
        authMethod:
          d.authMethod === 'email_key' || d.authMethod === 'special_login'
            ? (d.authMethod as AuthMethod)
            : 'google',
        specialLoginHint: String(d.specialLoginHint ?? ''),
        deviceSummary: String(d.deviceSummary ?? ''),
        createdAt: timestampToIso(d.createdAt),
      };
    });
    return events.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllExamsForOwner(): Promise<GeneratedExam[]> {
  const path = 'exams';
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    const exams = snap.docs.map((docSnap) =>
      mapExam(docSnap.id, docSnap.data() as Record<string, unknown>),
    );
    return exams.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllAttemptsForOwner(): Promise<TestAttemptRecord[]> {
  const path = 'testAttempts';
  try {
    const snap = await getDocs(query(collection(db, path), limit(250)));
    const attempts = snap.docs.map((docSnap) =>
      mapAttempt(docSnap.id, docSnap.data() as Record<string, unknown>),
    );
    return attempts.sort(
      (a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime(),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// --- Special Login Passes ---

export async function fetchAllSpecialLogins(): Promise<SpecialLoginRecord[]> {
  const path = 'specialLogins';
  try {
    const snap = await getDocs(query(collection(db, path), limit(150)));
    const list = snap.docs.map((docSnap) =>
      mapSpecialLogin(docSnap.id, docSnap.data() as Record<string, unknown>),
    );
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSpecialLoginPass(input: {
  rawCode: string;
  label: string;
  assignedEmail: string;
  roleGranted: SpecialLoginRole;
  maxUses: number;
  expiresAtIso?: string;
  notes: string;
  createdByUid: string;
}): Promise<SpecialLoginRecord> {
  const normalizedCode = normalizeSpecialCode(input.rawCode);
  if (normalizedCode.length < 6) {
    throw new Error('Special login code must be at least 6 characters.');
  }
  const codeHash = await hashSpecialLoginCode(normalizedCode);
  const codeHint = getSpecialCodeHint(normalizedCode);
  const path = `specialLogins/${codeHash}`;

  const docRef = doc(db, 'specialLogins', codeHash);
  const existingSnap = await getDoc(docRef);
  if (existingSnap.exists()) {
    throw new Error('A special login with this exact code already exists. Generate a new code.');
  }

  const maxUses = Math.max(1, Math.min(500, Math.round(input.maxUses || 1)));
  const assignedEmail = clampString(input.assignedEmail.toLowerCase(), 160);
  const label = clampString(input.label, 80) || 'Special Access Pass';
  const notes = clampString(input.notes, 300);

  const payload: Record<string, unknown> = {
    codeHash,
    codeHint,
    label,
    assignedEmail,
    roleGranted: input.roleGranted,
    maxUses,
    usedCount: 0,
    status: 'active',
    notes,
    createdByUid: sanitizeId(input.createdByUid),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.expiresAtIso) {
    const expDate = new Date(input.expiresAtIso);
    if (!Number.isNaN(expDate.getTime())) {
      payload.expiresAt = Timestamp.fromDate(expDate);
    }
  }

  try {
    await setDoc(docRef, payload);
    return {
      codeHash,
      codeHint,
      label,
      assignedEmail,
      roleGranted: input.roleGranted,
      maxUses,
      usedCount: 0,
      status: 'active',
      expiresAt: input.expiresAtIso || undefined,
      notes,
      createdByUid: sanitizeId(input.createdByUid),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSpecialLoginStatus(
  codeHash: string,
  status: 'active' | 'revoked',
): Promise<void> {
  const path = `specialLogins/${codeHash}`;
  try {
    await updateDoc(doc(db, 'specialLogins', codeHash), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSpecialLoginPass(codeHash: string): Promise<void> {
  const path = `specialLogins/${codeHash}`;
  try {
    await deleteDoc(doc(db, 'specialLogins', codeHash));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchRedemptionsForSpecialLogin(
  codeHash: string,
): Promise<SpecialLoginRedemptionRecord[]> {
  const path = `specialLogins/${codeHash}/redemptions`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          uid: String(d.uid ?? docSnap.id),
          email: String(d.email ?? ''),
          displayName: String(d.displayName ?? ''),
          codeHash: String(d.codeHash ?? codeHash),
          label: String(d.label ?? ''),
          roleGranted:
            d.roleGranted === 'vip' || d.roleGranted === 'reviewer'
              ? (d.roleGranted as SpecialLoginRole)
              : 'student',
          redeemedAt: timestampToIso(d.redeemedAt),
        };
      })
      .sort((a, b) => new Date(b.redeemedAt).getTime() - new Date(a.redeemedAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Verifies a special login code and atomically redeems it for the signed-in user:
 *  - increments specialLogins/{codeHash}.usedCount
 *  - writes specialLogins/{codeHash}/redemptions/{uid}
 *  - upgrades users/{uid}.accountTier + specialLoginHash + specialLoginLabel
 */
export async function redeemSpecialLoginCode(input: {
  rawCode: string;
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}): Promise<{ label: string; roleGranted: SpecialLoginRole; codeHint: string; codeHash: string }> {
  const normalizedCode = normalizeSpecialCode(input.rawCode);
  if (normalizedCode.length < 6) {
    throw new Error('Please enter a valid special login code.');
  }

  const codeHash = await hashSpecialLoginCode(normalizedCode);
  const safeUid = sanitizeId(input.uid);
  const specialRef = doc(db, 'specialLogins', codeHash);
  const redemptionRef = doc(db, 'specialLogins', codeHash, 'redemptions', safeUid);
  const userRef = doc(db, 'users', safeUid);

  const passSnap = await getDoc(specialRef);
  if (!passSnap.exists()) {
    throw new Error('That special login code was not found. Double-check the code and try again.');
  }

  const pass = mapSpecialLogin(passSnap.id, passSnap.data() as Record<string, unknown>);
  if (pass.status !== 'active') {
    throw new Error('This special login pass has been revoked by the owner.');
  }
  if (pass.expiresAt && new Date(pass.expiresAt).getTime() <= Date.now()) {
    throw new Error('This special login pass has expired.');
  }

  const existingRedemption = await getDoc(redemptionRef);
  if (existingRedemption.exists()) {
    return {
      label: pass.label,
      roleGranted: pass.roleGranted,
      codeHint: pass.codeHint,
      codeHash: pass.codeHash,
    };
  }

  if (pass.usedCount >= pass.maxUses) {
    throw new Error('This special login pass has reached its maximum number of uses.');
  }
  if (pass.assignedEmail) {
    if (!input.emailVerified || input.email.trim().toLowerCase() !== pass.assignedEmail.toLowerCase()) {
      throw new Error(
        `This special login pass is reserved for a different verified email address.`,
      );
    }
  }

  try {
    const batch = writeBatch(db);
    batch.update(specialRef, {
      usedCount: increment(1),
      lastUsedAt: serverTimestamp(),
      lastUsedByUid: safeUid,
      lastUsedByEmail: clampString(input.email.toLowerCase(), 160),
      updatedAt: serverTimestamp(),
    });
    batch.set(redemptionRef, {
      uid: safeUid,
      email: clampString(input.email.toLowerCase(), 160),
      displayName: clampString(input.displayName, 80),
      codeHash,
      label: pass.label,
      roleGranted: pass.roleGranted,
      redeemedAt: serverTimestamp(),
    });
    batch.update(userRef, {
      accountTier: pass.roleGranted,
      specialLoginHash: codeHash,
      specialLoginLabel: pass.label,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      label: pass.label,
      roleGranted: pass.roleGranted,
      codeHint: pass.codeHint,
      codeHash,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `specialLogins/${codeHash}`);
  }
}

// --- Exams ---

export async function fetchUserExams(uid: string): Promise<GeneratedExam[]> {
  const safeUid = sanitizeId(uid);
  const path = 'exams';
  try {
    const q = query(collection(db, path), where('ownerId', '==', safeUid), limit(50));
    const snap = await getDocs(q);
    const exams = snap.docs.map((docSnap) =>
      mapExam(docSnap.id, docSnap.data() as Record<string, unknown>),
    );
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

export async function saveExamToFirestore(
  uid: string,
  exam: GeneratedExam,
): Promise<GeneratedExam> {
  const safeUid = sanitizeId(uid);
  const examId = sanitizeId(exam.id);
  const path = `exams/${examId}`;

  const easyCount = exam.questions.filter((q) => q.difficulty === 'easy').length;
  const mediumCount = exam.questions.filter((q) => q.difficulty === 'medium').length;
  const hardCount = exam.questions.filter((q) => q.difficulty === 'hard').length;
  const totalPoints = Math.max(1, exam.questions.reduce((sum, q) => sum + (q.points || 0), 0));

  const boundedQuestions = exam.questions
    .slice(0, 35)
    .map((q, idx) => sanitizeQuestionForFirestore(q, idx));

  try {
    await setDoc(doc(db, 'exams', examId), {
      ownerId: safeUid,
      examTitle: clampString(exam.examTitle, 180) || 'Untitled Exam',
      courseCode: clampString(exam.courseCode, 40) || 'COURSE',
      sourceFileName: clampString(exam.sourceFileName, 200) || 'course.pdf',
      sourceFileSizeBytes: Math.max(0, Math.min(20000000, Number(exam.sourceFileSizeBytes) || 0)),
      subjectSummary: clampString(exam.subjectSummary, 800),
      estimatedMinutes: Math.max(1, Math.min(300, Number(exam.estimatedMinutes) || 20)),
      topicsCovered: (exam.topicsCovered || [])
        .slice(0, 15)
        .map((t) => clampString(t, 80))
        .filter(Boolean),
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
  const boundedQuestions = questions
    .slice(0, 35)
    .map((q, idx) => sanitizeQuestionForFirestore(q, idx));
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
    const q = query(collection(db, path), where('ownerId', '==', safeUid), limit(100));
    const snap = await getDocs(q);
    const records = snap.docs.map((docSnap) =>
      mapAttempt(docSnap.id, docSnap.data() as Record<string, unknown>),
    );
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
