import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  explainQuestionAnswer,
  generateExamFromPdf,
  generateQuestionDiagram,
  gradeStudentAnswer,
  mapGeminiError,
  type RawGeneratedQuestion,
  type UploadedAnswerFile,
} from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB decoded limit
const MAX_ANSWER_FILE_BYTES = 8 * 1024 * 1024; // 8 MB decoded limit
const ALLOWED_ANSWER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);
const ALLOWED_TYPES = new Set(['mcq', 'short_answer', 'essay'] as const);
const DIFFICULTY_RANK: Record<'easy' | 'medium' | 'hard', number> = {
  easy: 0,
  medium: 1,
  hard: 2,
};

const app = express();

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.use(express.json({ limit: '24mb' }));

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function validatePdfBase64(raw: unknown): { ok: true; data: string; bytes: number } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'Please upload a PDF file before generating questions.' };
  }
  const stripped = raw.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return { ok: false, error: 'Invalid PDF file encoding. Please upload a valid .pdf document.' };
  }
  const buf = Buffer.from(stripped, 'base64');
  if (buf.length < 8) {
    return { ok: false, error: 'The uploaded PDF file appears to be empty or corrupted.' };
  }
  if (buf.length > MAX_PDF_BYTES) {
    return { ok: false, error: 'PDF file exceeds the 15 MB limit. Please upload a smaller file.' };
  }
  // Verify PDF magic header (%PDF-)
  const header = buf.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    return { ok: false, error: 'The uploaded file is not a valid PDF document.' };
  }
  return { ok: true, data: stripped, bytes: buf.length };
}

function validateAnswerFile(
  raw: unknown,
): { ok: true; file: UploadedAnswerFile } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid uploaded answer file.' };
  }
  const obj = raw as { base64?: unknown; mimeType?: unknown; fileName?: unknown };
  const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
  if (!ALLOWED_ANSWER_MIMES.has(mimeType)) {
    return {
      ok: false,
      error: 'Unsupported answer file format. Upload a PNG, JPG, WebP image, PDF, or text file.',
    };
  }
  if (typeof obj.base64 !== 'string' || !obj.base64.trim()) {
    return { ok: false, error: 'Uploaded answer file appears empty.' };
  }
  const stripped = obj.base64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return { ok: false, error: 'Invalid file encoding on uploaded answer.' };
  }
  const buf = Buffer.from(stripped, 'base64');
  if (buf.length < 8) {
    return { ok: false, error: 'Uploaded answer file appears empty or corrupted.' };
  }
  if (buf.length > MAX_ANSWER_FILE_BYTES) {
    return { ok: false, error: 'Uploaded answer file exceeds the 8 MB limit.' };
  }

  // Verify magic bytes match declared MIME type
  const isPdf = buf.subarray(0, 5).toString('ascii') === '%PDF-';
  const isPng =
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (mimeType === 'application/pdf' && !isPdf) ||
    (mimeType === 'image/png' && !isPng) ||
    (mimeType === 'image/jpeg' && !isJpeg) ||
    (mimeType === 'image/webp' && !isWebp)
  ) {
    return { ok: false, error: 'File contents do not match the declared file type.' };
  }

  return {
    ok: true,
    file: {
      base64: stripped,
      mimeType: mimeType as UploadedAnswerFile['mimeType'],
      fileName: cleanText(obj.fileName, 160) || 'uploaded-answer',
    },
  };
}

function normalizeQuestion(raw: RawGeneratedQuestion, index: number) {
  const difficulty: 'easy' | 'medium' | 'hard' =
    raw.difficulty === 'easy' || raw.difficulty === 'medium' || raw.difficulty === 'hard'
      ? raw.difficulty
      : 'medium';
  const type: 'mcq' | 'short_answer' | 'essay' =
    raw.type === 'mcq' || raw.type === 'short_answer' || raw.type === 'essay'
      ? raw.type
      : 'short_answer';
  const options =
    type === 'mcq' && Array.isArray(raw.options)
      ? raw.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 6)
      : [];
  const defaultPoints =
    type === 'mcq'
      ? difficulty === 'easy'
        ? 2
        : difficulty === 'medium'
          ? 4
          : 6
      : type === 'short_answer'
        ? difficulty === 'easy'
          ? 4
          : difficulty === 'medium'
            ? 6
            : 10
        : difficulty === 'easy'
          ? 8
          : difficulty === 'medium'
            ? 12
            : 18;
  const points = clampInt(raw.points, 1, 50, defaultPoints);
  const rubric = Array.isArray(raw.rubric)
    ? raw.rubric.map((r) => String(r).trim()).filter(Boolean).slice(0, 8)
    : [];

  return {
    id: `q-${crypto.randomUUID().slice(0, 8)}-${index + 1}`,
    order: index + 1,
    difficulty,
    bloomLevel: cleanText(raw.bloomLevel, 40) || (difficulty === 'easy' ? 'Understand' : difficulty === 'medium' ? 'Apply' : 'Synthesize'),
    type,
    points,
    topic: cleanText(raw.topic, 100) || 'Core Concept',
    sourceHint: cleanText(raw.sourceHint, 120) || 'Course PDF',
    prompt: cleanText(raw.prompt, 2000),
    options,
    correctAnswer: cleanText(raw.correctAnswer, 3000),
    explanation: cleanText(raw.explanation, 2500),
    rubric,
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.post('/api/generate-exam', async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const pdfCheck = validatePdfBase64(body.pdfBase64);
    if (!pdfCheck.ok) {
      res.status(400).json({ error: pdfCheck.error });
      return;
    }

    const fileName = cleanText(body.fileName, 180) || 'course-material.pdf';
    const easyCount = clampInt(body.easyCount, 0, 12, 4);
    const mediumCount = clampInt(body.mediumCount, 0, 12, 4);
    const hardCount = clampInt(body.hardCount, 0, 12, 3);
    const total = easyCount + mediumCount + hardCount;

    if (total < 1 || total > 30) {
      res.status(400).json({
        error: 'Please choose between 1 and 30 total questions across Easy, Medium, and Hard.',
      });
      return;
    }

    const requestedTypes: Array<'mcq' | 'short_answer' | 'essay'> = Array.isArray(body.questionTypes)
      ? body.questionTypes.filter((t: unknown): t is 'mcq' | 'short_answer' | 'essay' =>
          typeof t === 'string' && ALLOWED_TYPES.has(t as 'mcq' | 'short_answer' | 'essay'),
        )
      : ['mcq', 'short_answer', 'essay'];

    if (requestedTypes.length === 0) {
      res.status(400).json({ error: 'Select at least one question format.' });
      return;
    }

    const focusNotes = cleanText(body.focusNotes, 800);
    const customTitle = cleanText(body.customTitle, 140);
    const customCourseCode = cleanText(body.customCourseCode, 32);
    const includeDiagrams = body.includeDiagrams !== false;

    const rawExam = await generateExamFromPdf({
      pdfBase64: pdfCheck.data,
      fileName,
      easyCount,
      mediumCount,
      hardCount,
      questionTypes: requestedTypes,
      focusNotes,
      customTitle,
      customCourseCode,
      includeDiagrams,
    });

    const sortedRaw = [...rawExam.questions]
      .filter((q) => q && typeof q.prompt === 'string' && q.prompt.trim().length > 0)
      .sort((a, b) => (DIFFICULTY_RANK[a.difficulty] ?? 1) - (DIFFICULTY_RANK[b.difficulty] ?? 1));

    const questions = sortedRaw.map((q, idx) => normalizeQuestion(q, idx));

    if (questions.length === 0) {
      res.status(502).json({ error: 'Generated exam contained no valid questions. Please retry.' });
      return;
    }

    // Auto-generate crisp vector SVG diagrams for questions flagged as needing a figure
    if (includeDiagrams) {
      const candidates = sortedRaw
        .map((raw, idx) => ({ raw, idx }))
        .filter(({ raw }) => Boolean(raw.needsDiagram));
      const MAX_AUTO_DIAGRAMS = 8;
      const toDraw = candidates.slice(0, MAX_AUTO_DIAGRAMS);
      const CONCURRENCY = 4;

      for (let i = 0; i < toDraw.length; i += CONCURRENCY) {
        const batch = toDraw.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async ({ raw, idx }) => {
            const target = questions[idx];
            if (!target) return;
            try {
              const diagram = await generateQuestionDiagram({
                prompt: target.prompt,
                topic: target.topic,
                difficulty: target.difficulty,
                diagramCaption: cleanText(raw.diagramCaption, 220),
                diagramSpec: cleanText(raw.diagramSpec, 800),
              });
              (target as typeof target & { diagram?: typeof diagram }).diagram = diagram;
            } catch (diagErr) {
              console.warn(
                `[generate-exam] skipped diagram for Q${target.order}:`,
                diagErr instanceof Error ? diagErr.message : diagErr,
              );
            }
          }),
        );
      }
    }

    const topicsCovered = Array.isArray(rawExam.topicsCovered)
      ? rawExam.topicsCovered.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
      : [];

    const exam = {
      id: `exam-${crypto.randomUUID()}`,
      examTitle: customTitle || cleanText(rawExam.examTitle, 160) || fileName.replace(/\.pdf$/i, ''),
      courseCode: customCourseCode || cleanText(rawExam.courseCode, 32) || 'COURSE',
      sourceFileName: fileName,
      sourceFileSizeBytes: pdfCheck.bytes,
      createdAt: new Date().toISOString(),
      subjectSummary: cleanText(rawExam.subjectSummary, 500),
      estimatedMinutes: clampInt(rawExam.estimatedMinutes, 5, 300, Math.max(15, questions.length * 4)),
      topicsCovered,
      questions,
    };

    res.json({ exam });
  } catch (error) {
    const mapped = mapGeminiError(error);
    console.error('[generate-exam]', mapped.status, mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/grade-answer', async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const prompt = cleanText(body.prompt, 2000);
    const modelAnswer = cleanText(body.modelAnswer, 3000);
    const studentAnswer = cleanText(body.studentAnswer, 4000);
    const maxPoints = clampInt(body.maxPoints, 1, 50, 5);
    const difficulty: 'easy' | 'medium' | 'hard' =
      body.difficulty === 'easy' || body.difficulty === 'medium' || body.difficulty === 'hard'
        ? body.difficulty
        : 'medium';
    const rubric = Array.isArray(body.rubric)
      ? body.rubric.map((r: unknown) => cleanText(r, 300)).filter(Boolean).slice(0, 8)
      : [];

    let answerFile: UploadedAnswerFile | undefined;
    if (body.answerFile) {
      const check = validateAnswerFile(body.answerFile);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      answerFile = check.file;
    }

    if (!prompt || (!studentAnswer && !answerFile)) {
      res.status(400).json({
        error: 'Please type an answer or upload an answer file before submitting for grading.',
      });
      return;
    }

    const result = await gradeStudentAnswer({
      prompt,
      difficulty,
      maxPoints,
      modelAnswer,
      rubric,
      studentAnswer,
      answerFile,
    });

    const clampedScore = Math.max(0, Math.min(maxPoints, Math.round(Number(result.score) * 2) / 2));
    const verdict: 'full' | 'partial' | 'needs_review' =
      result.verdict === 'full' || result.verdict === 'partial' || result.verdict === 'needs_review'
        ? result.verdict
        : clampedScore >= maxPoints * 0.85
          ? 'full'
          : clampedScore >= maxPoints * 0.4
            ? 'partial'
            : 'needs_review';

    res.json({
      evaluation: {
        score: clampedScore,
        maxPoints,
        verdict,
        feedback: cleanText(result.feedback, 1200),
        strengths: Array.isArray(result.strengths)
          ? result.strengths.map((s) => cleanText(s, 300)).filter(Boolean).slice(0, 5)
          : [],
        missingPoints: Array.isArray(result.missingPoints)
          ? result.missingPoints.map((m) => cleanText(m, 300)).filter(Boolean).slice(0, 5)
          : [],
        transcribedAnswer: result.transcribedAnswer
          ? cleanText(result.transcribedAnswer, 3000)
          : undefined,
      },
    });
  } catch (error) {
    const mapped = mapGeminiError(error);
    console.error('[grade-answer]', mapped.status, mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/explain-answer', async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const prompt = cleanText(body.prompt, 2000);
    const correctAnswer = cleanText(body.correctAnswer, 3000);
    const userQuestion = cleanText(body.userQuestion, 1000);

    if (!prompt || !correctAnswer || !userQuestion) {
      res.status(400).json({ error: 'Please enter a question to explain.' });
      return;
    }

    const difficulty: 'easy' | 'medium' | 'hard' =
      body.difficulty === 'easy' || body.difficulty === 'medium' || body.difficulty === 'hard'
        ? body.difficulty
        : 'medium';
    const type: 'mcq' | 'short_answer' | 'essay' =
      body.type === 'mcq' || body.type === 'short_answer' || body.type === 'essay'
        ? body.type
        : 'short_answer';
    const options = Array.isArray(body.options)
      ? body.options.map((o: unknown) => cleanText(o, 500)).filter(Boolean).slice(0, 6)
      : [];
    const rubric = Array.isArray(body.rubric)
      ? body.rubric.map((r: unknown) => cleanText(r, 350)).filter(Boolean).slice(0, 8)
      : [];
    const history = Array.isArray(body.history)
      ? body.history
          .filter(
            (m: unknown): m is { role: 'user' | 'assistant'; text: string } =>
              Boolean(m) &&
              typeof m === 'object' &&
              ((m as { role?: string }).role === 'user' ||
                (m as { role?: string }).role === 'assistant') &&
              typeof (m as { text?: string }).text === 'string',
          )
          .slice(-6)
          .map((m: { role: 'user' | 'assistant'; text: string }) => ({
            role: m.role,
            text: cleanText(m.text, 1200),
          }))
      : [];

    const explanation = await explainQuestionAnswer({
      prompt,
      difficulty,
      type,
      topic: cleanText(body.topic, 120) || 'Core Concept',
      sourceHint: cleanText(body.sourceHint, 140) || 'Course PDF',
      options,
      correctAnswer,
      baseExplanation: cleanText(body.baseExplanation, 2000),
      rubric,
      userQuestion,
      history,
    });

    res.json({ explanation });
  } catch (error) {
    const mapped = mapGeminiError(error);
    console.error('[explain-answer]', mapped.status, mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

app.post('/api/generate-diagram', async (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const prompt = cleanText(body.prompt, 2000);
    if (!prompt) {
      res.status(400).json({ error: 'Question prompt is required to generate a diagram.' });
      return;
    }
    const difficulty: 'easy' | 'medium' | 'hard' =
      body.difficulty === 'easy' || body.difficulty === 'medium' || body.difficulty === 'hard'
        ? body.difficulty
        : 'medium';
    const topic = cleanText(body.topic, 120) || 'Core Concept';
    const diagramSpec = cleanText(body.diagramSpec, 800);
    const diagramCaption = cleanText(body.diagramCaption, 220);

    const diagram = await generateQuestionDiagram({
      prompt,
      topic,
      difficulty,
      diagramSpec,
      diagramCaption,
    });

    res.json({ diagram });
  } catch (error) {
    const mapped = mapGeminiError(error);
    console.error('[generate-diagram]', mapped.status, mapped.message);
    res.status(mapped.status).json({ error: mapped.message });
  }
});

// JSON body parse errors (e.g. oversized payload)
app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({ error: 'Uploaded PDF is too large. Please upload a PDF under 15 MB.' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid request format.' });
    return;
  }
  next(err);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  // Ensure /student redirects once to /student/ (strict path check avoids redirecting /student/)
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' && req.path === '/student') {
      res.redirect(301, '/student/');
      return;
    }
    next();
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'mpa',
    });
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.path.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
      } else if (req.path === '/sw.js' || req.path === '/dev-sw.js') {
        res.setHeader('Service-Worker-Allowed', '/');
        res.setHeader('Cache-Control', 'no-cache');
      } else if (req.path.startsWith('/downloads/') && req.path.endsWith('.zip')) {
        const safeFile = path.basename(req.path);
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
      }
      next();
    });
    app.use(vite.middlewares);
    // SPA fallback in dev mode for deep links inside /student/ or /
    app.use('*', async (req: Request, res: Response, next: NextFunction) => {
      if (req.originalUrl.startsWith('/api/') || path.extname(req.path)) {
        next();
        return;
      }
      try {
        const isStudent = req.path === '/student/' || req.path.startsWith('/student/');
        const templatePath = isStudent
          ? path.resolve(__dirname, 'student/index.html')
          : path.resolve(__dirname, 'index.html');
        const template = fs.readFileSync(templatePath, 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  } else if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (path.basename(filePath) === 'sw.js') {
            res.setHeader('Service-Worker-Allowed', '/');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith('.zip')) {
            const safeFile = path.basename(filePath);
            res.setHeader('Content-Type', 'application/zip');
            res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
          }
        },
      }),
    );
    app.get('/student/*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'student/index.html'));
    });
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    console.warn('dist directory not found. Run npm run build before starting in production mode.');
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EDWARDS ESCALE server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
