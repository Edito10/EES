import { GoogleGenAI } from '@google/genai';
import { sanitizeSvgDiagram } from './svg.ts';

const MODEL_NAME = 'gemini-helium';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.',
    );
    (err as Error & { status?: number }).status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export interface GenerateExamInput {
  pdfBase64: string;
  fileName: string;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
  questionTypes: Array<'mcq' | 'short_answer' | 'essay'>;
  focusNotes: string;
  customTitle: string;
  customCourseCode: string;
  includeDiagrams?: boolean;
}

export interface RawGeneratedQuestion {
  difficulty: 'easy' | 'medium' | 'hard';
  bloomLevel: string;
  type: 'mcq' | 'short_answer' | 'essay';
  points: number;
  topic: string;
  sourceHint: string;
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  rubric: string[];
  needsDiagram?: boolean;
  diagramCaption?: string;
  diagramSpec?: string;
}

export interface RawGeneratedExam {
  examTitle: string;
  courseCode: string;
  subjectSummary: string;
  estimatedMinutes: number;
  topicsCovered: string[];
  questions: RawGeneratedQuestion[];
}

const EXAM_JSON_SCHEMA = {
  type: 'object',
  properties: {
    examTitle: {
      type: 'string',
      description: 'Formal university-style exam title derived from the course PDF.',
    },
    courseCode: {
      type: 'string',
      description: 'Detected course code (e.g. CS 201, BIO 104) or short subject code.',
    },
    subjectSummary: {
      type: 'string',
      description: 'Concise 1-2 sentence overview of what this course material covers.',
    },
    estimatedMinutes: {
      type: 'integer',
      description: 'Realistic total time in minutes to complete the entire exam.',
    },
    topicsCovered: {
      type: 'array',
      items: { type: 'string' },
      description: '3 to 8 distinct core topics drawn directly from the PDF.',
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          difficulty: {
            type: 'string',
            enum: ['easy', 'medium', 'hard'],
          },
          bloomLevel: {
            type: 'string',
            description:
              'Cognitive tier such as Remember, Understand, Apply, Analyze, Evaluate, or Synthesize.',
          },
          type: {
            type: 'string',
            enum: ['mcq', 'short_answer', 'essay'],
          },
          points: {
            type: 'integer',
            description: 'Point value scaled to difficulty and type.',
          },
          topic: {
            type: 'string',
            description: 'Specific concept or lecture topic tested.',
          },
          sourceHint: {
            type: 'string',
            description:
              'Where in the uploaded PDF this question is grounded (e.g., Page 4 · Section 2.1, or Lecture 3 slides).',
          },
          prompt: {
            type: 'string',
            description: 'Clear, unambiguous, self-contained exam question prompt.',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description:
              'For mcq questions, exactly 4 plausible answer choices without letter prefixes like A). Empty array for short_answer or essay.',
          },
          correctAnswer: {
            type: 'string',
            description:
              'For mcq questions, the exact text of the single correct option (matching one entry in options). For short_answer or essay, a thorough model answer.',
          },
          explanation: {
            type: 'string',
            description:
              'Pedagogical explanation clarifying why the answer is right and addressing common misconceptions.',
          },
          rubric: {
            type: 'array',
            items: { type: 'string' },
            description:
              '2 to 5 concise grading criteria for short_answer and essay questions. For mcq, 1 brief verification note.',
          },
          needsDiagram: {
            type: 'boolean',
            description:
              'Set to true ONLY when a crisp vector diagram, graph, geometric figure, circuit, free-body diagram, flowchart, tree, Venn diagram, pathway, or schematic genuinely helps understand or solve the question. Set to false for pure text recall/definition questions.',
          },
          diagramCaption: {
            type: 'string',
            description:
              'Short academic caption describing the figure (e.g., "Force diagram of a block on a 30° inclined plane"). Empty string if needsDiagram is false.',
          },
          diagramSpec: {
            type: 'string',
            description:
              'Exact technical blueprint of what to draw in the diagram: figure type, axes/ranges, vertices/angles/side lengths, vectors, nodes/edges, key labels, and values. Do NOT reveal the hidden answer inside the diagram! Empty string if needsDiagram is false.',
          },
        },
        required: [
          'difficulty',
          'bloomLevel',
          'type',
          'points',
          'topic',
          'sourceHint',
          'prompt',
          'options',
          'correctAnswer',
          'explanation',
          'rubric',
          'needsDiagram',
          'diagramCaption',
          'diagramSpec',
        ],
      },
    },
  },
  required: [
    'examTitle',
    'courseCode',
    'subjectSummary',
    'estimatedMinutes',
    'topicsCovered',
    'questions',
  ],
};

const GRADE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    score: {
      type: 'number',
      description: 'Awarded score between 0 and maxPoints (half-points allowed).',
    },
    verdict: {
      type: 'string',
      enum: ['full', 'partial', 'needs_review'],
    },
    feedback: {
      type: 'string',
      description: 'Clear, constructive 2-3 sentence grader feedback explaining the score.',
    },
    strengths: {
      type: 'array',
      items: { type: 'string' },
      description: 'Specific accurate points or reasoning the student demonstrated.',
    },
    missingPoints: {
      type: 'array',
      items: { type: 'string' },
      description: 'Key missing concepts, errors, or depth needed for full credit.',
    },
    transcribedAnswer: {
      type: 'string',
      description:
        'If the student uploaded an image or PDF of handwritten/typed work, provide a concise faithful transcription (using LaTeX $...$ for math) of what was written in the file. Empty string if only typed text was provided.',
    },
  },
  required: ['score', 'verdict', 'feedback', 'strengths', 'missingPoints'],
};

function parseJsonResponse<T>(rawText: string | undefined, fallbackLabel: string): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new Error(`The model returned an empty response while ${fallbackLabel}.`);
  }
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error(`Could not parse structured output while ${fallbackLabel}. Please try again.`);
  }
}

export function mapGeminiError(error: unknown): { status: number; message: string } {
  const err = error as { status?: number; code?: number; message?: string };
  const status = typeof err?.status === 'number' ? err.status : 500;
  const msg = typeof err?.message === 'string' ? err.message : 'Unexpected server error.';

  if (
    status === 403 ||
    /PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(msg)
  ) {
    return {
      status: 403,
      message:
        'Your Gemini API key could not be verified. Please check or select a valid key in Settings > Secrets.',
    };
  }

  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    return {
      status: 429,
      message:
        'Rate limit or quota reached for the Gemini API. Please wait a moment and try again, or verify your key tier in Settings > Secrets.',
    };
  }

  if (/not found/i.test(msg) && status === 404) {
    return {
      status: 404,
      message: `The requested AI model (${MODEL_NAME}) was not found for this API configuration.`,
    };
  }

  if (status >= 400 && status < 500) {
    return { status, message: msg };
  }

  return { status: 500, message: msg };
}

export async function generateExamFromPdf(input: GenerateExamInput): Promise<RawGeneratedExam> {
  const ai = getClient();
  const totalCount = input.easyCount + input.mediumCount + input.hardCount;
  const typeList = input.questionTypes
    .map((t) =>
      t === 'mcq'
        ? 'mcq (multiple choice with exactly 4 distinct plausible options)'
        : t === 'short_answer'
          ? 'short_answer (concise constructed response, 2-4 sentences or calculation)'
          : 'essay (extended analytical, synthesis, or proof problem)',
    )
    .join(', ');

  const systemInstruction = `You are a distinguished university professor and psychometric assessment designer.
Your task is to read the uploaded course PDF deeply and craft a rigorous, fair, original examination progressing strictly from Easy to Medium to Hard following Bloom's Taxonomy:

- Easy (Remember / Understand): Test foundational definitions, core concepts, terminology, direct facts, and basic relationships explicitly taught in the PDF. Straightforward point values (e.g., 2 pts for mcq, 4 pts for short_answer, 8 pts for essay).
- Medium (Apply / Analyze): Test multi-step application, comparing/contrasting mechanisms, diagnosing realistic scenarios, interpreting equations or examples, and applying concepts to slightly new contexts. Higher point values (e.g., 4 pts for mcq, 6 pts for short_answer, 12 pts for essay).
- Hard (Evaluate / Synthesize / Create): Test deep mastery — cross-topic synthesis, identifying hidden assumptions, proving/deriving relationships, evaluating trade-offs, spotting flaws in flawed reasoning, and solving novel edge cases. Highest point values (e.g., 6 pts for mcq, 10 pts for short_answer, 18 pts for essay).

Quality rules:
1. Ground EVERY question strictly in the uploaded PDF content — cite accurate section titles, headings, slide numbers, or page numbers in sourceHint. Never fabricate citations or ask about topics absent from the PDF.
2. Order questions strictly: all "easy" questions first, then all "medium" questions, then all "hard" questions.
3. For "mcq" questions: provide exactly 4 plausible, similarly worded options (NO "A)", "B)" prefixes, NO "all of the above" crutches unless genuinely pedagogically sound). Ensure correctAnswer matches one option string verbatim.
4. For "short_answer" and "essay" questions: set options to [] and provide a complete model answer in correctAnswer plus 2-5 concrete rubric criteria.
5. Distribute the requested question types naturally across the difficulty tiers while keeping exact counts per tier.
6. Mathematical & Scientific Notation (CRITICAL):
   - Always render EVERY mathematical symbol, expression, equation, variable, exponent, subscript, fraction, root, integral, derivative, summation, product, limit, vector, matrix, inequality, set notation, logical symbol, and Greek letter using proper LaTeX math delimiters:
     * Inline math: $...$ (e.g., $f(x) = \\frac{x^2 + 1}{\\sqrt{x}}$, $x \\le 5$, $\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$, $\\int_{0}^{\\pi} \\sin(\\theta)\\,d\\theta$, $\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1$, $\\frac{\\partial u}{\\partial t}$, $\\alpha, \\beta, \\lambda, \\sigma, \\Delta$, $\\forall x \\in \\mathbb{R}$, $\\vec{v} \\cdot \\vec{w}$, $\\mathbf{A}^{-1}$).
     * Display math for standalone equations, systems, or matrices: $$...$$ (e.g., $$\\mathbf{A} = \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}$$).
   - Use actual standard mathematical functions inside LaTeX ($\\sin$, $\\cos$, $\\tan$, $\\ln$, $\\log$, $\\exp$, $\\lim$, $\\max$, $\\min$, $\\det$, $\\arg$, $\\frac{}{}$, $\\sqrt{}$, $\\int$, $\\sum$, $\\prod$, $\\partial$, $\\nabla$, $\\infty$, $\\pm$, $\\times$, $\\div$, $\\neq$, $\\approx$, $\\equiv$, $\\le$, $\\ge$, $\\in$, $\\notin$, $\\subset$, $\\cup$, $\\cap$, $\\emptyset$, $\\Rightarrow$, $\\Leftrightarrow$).
   - NEVER write raw ASCII shortcuts like "sqrt(x)", "x^2/(x+1)", "sum from i=1 to n", "int_0^1", "<=", ">=", "!=", "->", "inf", "pi", or "theta" outside LaTeX.
   - Apply this rule consistently across prompt, options, correctAnswer, explanation, and rubric fields. Remember to escape backslashes properly inside JSON strings.${
     input.includeDiagrams !== false
       ? `
7. Visual Diagrams (When Helpful):
   - Set "needsDiagram": true on questions that genuinely benefit from a visual figure (for example: geometry shapes/angles/circles, coordinate plane graphs/curves/calculus areas, physics free-body diagrams/optics/waves/circuits, chemistry energy profiles/molecular sketches, biology cycles/pathways/cells, economics supply-demand curves, statistics histograms/box plots/Venn diagrams/probability trees, or computer science trees/graphs/automata/state diagrams/flowcharts).
   - Keep "needsDiagram": false for straightforward definition, terminology, or pure prose questions — do not force unnecessary diagrams.
   - When "needsDiagram" is true, write a concise "diagramCaption" and a precise "diagramSpec" specifying exact shapes, axes, coordinates, labels, angles, and arrows. Never reveal the final answer inside the diagram! You may refer to "the figure below" in the prompt.`
       : `
7. Diagrams are disabled for this run: set "needsDiagram": false, "diagramCaption": "", and "diagramSpec": "" on every question.`
   }`;

  const userPrompt = [
    `Uploaded course PDF filename: "${input.fileName}"`,
    `Generate EXACTLY ${totalCount} exam questions with this exact difficulty breakdown:`,
    `- Easy: ${input.easyCount} question(s)`,
    `- Medium: ${input.mediumCount} question(s)`,
    `- Hard: ${input.hardCount} question(s)`,
    `Allowed question types: ${typeList}.`,
    input.customTitle ? `Use this exam title: "${input.customTitle}".` : '',
    input.customCourseCode ? `Use this course code: "${input.customCourseCode}".` : '',
    input.focusNotes
      ? `Instructor / student focus notes to prioritize: "${input.focusNotes}".`
      : '',
    `Ensure every single question tests a distinct concept or skill across the document. Return valid JSON matching the required schema.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: systemInstruction,
    input: [
      {
        type: 'document',
        mime_type: 'application/pdf',
        data: input.pdfBase64,
      },
      {
        type: 'text',
        text: userPrompt,
      },
    ],
    generation_config: {
      thinking_level: 'medium',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: EXAM_JSON_SCHEMA,
    },
    store: false,
  });

  const parsed = parseJsonResponse<RawGeneratedExam>(
    interaction.output_text,
    'generating exam questions',
  );

  if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error('No questions could be generated from this PDF. Please try a text-rich course PDF.');
  }

  return parsed;
}

export interface UploadedAnswerFile {
  base64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
  fileName: string;
}

export interface GradeAnswerInput {
  prompt: string;
  difficulty: 'easy' | 'medium' | 'hard';
  maxPoints: number;
  modelAnswer: string;
  rubric: string[];
  studentAnswer: string;
  answerFile?: UploadedAnswerFile;
}

export interface RawGradeResult {
  score: number;
  verdict: 'full' | 'partial' | 'needs_review';
  feedback: string;
  strengths: string[];
  missingPoints: string[];
  transcribedAnswer?: string;
}

export async function gradeStudentAnswer(input: GradeAnswerInput): Promise<RawGradeResult> {
  const ai = getClient();

  const systemInstruction = `You are a fair, encouraging university teaching assistant grading a student's constructed-response exam answer against the provided rubric and model answer.
Award partial credit thoughtfully when core reasoning is sound even if phrasing differs from the model answer.
If the student attached an image (such as a photo or scan of handwritten work) or a PDF document, carefully read all text, equations, steps, and diagrams inside the attachment, transcribe the student's work faithfully in "transcribedAnswer" (using LaTeX $...$ for math), and grade that work combined with any typed notes. If the attachment is blank, unreadable, or unrelated, note that clearly in feedback and score accordingly.
Keep score between 0 and maxPoints (nearest 0.5). Set verdict to:
- "full" if score >= 85% of maxPoints
- "partial" if score >= 40% and < 85% of maxPoints
- "needs_review" if score < 40% of maxPoints.
Use proper LaTeX math delimiters ($...$ inline, $$...$$ display) and actual mathematical symbols whenever referencing formulas, equations, fractions, roots, integrals, derivatives, Greek letters, or functions in feedback, strengths, missingPoints, and transcribedAnswer.`;

  const metaJson = JSON.stringify({
    question: input.prompt,
    difficulty: input.difficulty,
    maxPoints: input.maxPoints,
    modelAnswer: input.modelAnswer,
    rubric: input.rubric,
    studentTypedNotes: input.studentAnswer || '(none — see attached file)',
    attachedFileName: input.answerFile?.fileName || undefined,
  });

  const interactionInput = input.answerFile
    ? [
        input.answerFile.mimeType === 'application/pdf'
          ? {
              type: 'document' as const,
              mime_type: 'application/pdf' as const,
              data: input.answerFile.base64,
            }
          : {
              type: 'image' as const,
              mime_type: input.answerFile.mimeType,
              data: input.answerFile.base64,
            },
        {
          type: 'text' as const,
          text: metaJson,
        },
      ]
    : metaJson;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: systemInstruction,
    input: interactionInput,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: GRADE_JSON_SCHEMA,
    },
    store: false,
  });

  return parseJsonResponse<RawGradeResult>(interaction.output_text, 'evaluating your answer');
}

export interface ExplainAnswerInput {
  prompt: string;
  difficulty: 'easy' | 'medium' | 'hard';
  type: 'mcq' | 'short_answer' | 'essay';
  topic: string;
  sourceHint: string;
  options: string[];
  correctAnswer: string;
  baseExplanation: string;
  rubric: string[];
  userQuestion: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export async function explainQuestionAnswer(input: ExplainAnswerInput): Promise<string> {
  const ai = getClient();

  const systemInstruction = `You are a clear, patient university tutor built into EDWARDS ESCALE.
Explain why the provided exam answer is correct using crisp plain text (short paragraphs and simple numbered or bulleted lines—no markdown bold asterisks, no HTML, no code fences).
Always write mathematical expressions, equations, functions, fractions, roots, integrals, summations, limits, vectors, matrices, Greek letters, and inequalities using proper LaTeX delimiters ($...$ inline, $$...$$ display) so they render with genuine mathematical symbols—never raw ASCII like sqrt(x), <=, >=, !=, or "integral from 0 to 1".
Tailor your explanation to the difficulty level (${input.difficulty}) and directly answer the student's follow-up question.
When asked about multiple-choice distractors, briefly contrast each wrong option against the correct concept. Keep explanations concise, accurate, and genuinely illuminating (around 80-220 words unless the question requires deeper step-by-step math/proof reasoning).`;

  const contextBlock = [
    `Topic: ${input.topic}`,
    `Difficulty: ${input.difficulty.toUpperCase()} (${input.type.replace('_', ' ')})`,
    `PDF Reference: ${input.sourceHint}`,
    `Question: ${input.prompt}`,
    input.options.length > 0 ? `Choices:\n${input.options.map((o, i) => `${['A', 'B', 'C', 'D', 'E', 'F'][i] ?? i + 1}. ${o}`).join('\n')}` : '',
    `Correct / Model Answer: ${input.correctAnswer}`,
    input.baseExplanation ? `Brief Note: ${input.baseExplanation}` : '',
    input.rubric.length > 0 ? `Rubric Points: ${input.rubric.join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const historyLines = input.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text}`)
    .join('\n');

  const fullPrompt = [
    contextBlock,
    historyLines ? `Previous conversation:\n${historyLines}` : '',
    `Student asks: ${input.userQuestion}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: systemInstruction,
    input: fullPrompt,
    generation_config: {
      thinking_level: 'low',
    },
    store: false,
  });

  const text = (interaction.output_text ?? '').trim();
  if (!text) {
    throw new Error('The AI tutor returned an empty explanation. Please try again.');
  }
  return text;
}

export interface GenerateDiagramInput {
  prompt: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  diagramSpec?: string;
  diagramCaption?: string;
}

export interface GeneratedDiagramResult {
  svg: string;
  caption: string;
  alt: string;
}

const DIAGRAM_JSON_SCHEMA = {
  type: 'object',
  properties: {
    caption: {
      type: 'string',
      description: 'Concise academic figure caption (6-16 words).',
    },
    alt: {
      type: 'string',
      description: 'Accessible alt text describing the diagram briefly without giving away the answer.',
    },
    svg: {
      type: 'string',
      description:
        'Complete self-contained vector SVG string starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 320"> and ending with </svg>.',
    },
  },
  required: ['caption', 'alt', 'svg'],
};

export async function generateQuestionDiagram(
  input: GenerateDiagramInput,
): Promise<GeneratedDiagramResult> {
  const ai = getClient();

  const systemInstruction = `You are a master scientific & mathematical textbook illustrator who creates razor-sharp, publication-grade SVG diagrams for university examinations.

Design & Geometry Rules (CRITICAL):
1. Canvas: ALWAYS use viewBox="0 0 560 320" (or 0 0 560 340 if taller space helps). Place a soft background <rect width="100%" height="100%" rx="12" fill="#F8F6FD"/>. Keep all content strictly inside a safe margin (x: 36..524, y: 28..292) so nothing ever clips.
2. Academic Palette (high contrast on #F8F6FD for both dark UI and white print):
   - Primary ink, axes, frames, text: #1E1B2E
   - Muted gridlines / dashed guides: #D6CEE8
   - Primary accent (curves, highlighted vectors, key nodes): #6D28D9 (fill tint: #EDE9FE)
   - Secondary accents: #0F766E (teal, fill #CCFBF1), #2563EB (blue, fill #DBEAFE), #B45309 (amber, fill #FEF3C7), #BE123C (rose, fill #FFE4E6)
3. Typography & Labels:
   - Set font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" on labels, and font-family="ui-monospace, SFMono-Regular, monospace" or italic serif for math variables (x, y, f(x), θ).
   - Minimum font-size 12px (prefer 13-15px). Use text-anchor="middle" carefully and give EVERY label generous whitespace so NO text overlaps lines, arrows, axes, or other labels.
   - Use actual Unicode math symbols directly in SVG text: θ, π, α, β, γ, Δ, Σ, ∫, √, ≤, ≥, ≠, ≈, °, →, −, ×, ÷, ², ³, ₀, ₁, ₂, ∞, ±, Ω, μ. Never write ASCII shortcuts like "sqrt(", "theta", "<=", or "->".
4. Precision:
   - Define clean <defs><marker id="arrow" ...> and <marker id="arrowPurple" ...> arrowheads for axes, vectors, rays, flowcharts, and directed edges.
   - Draw mathematically accurate curves (smooth cubic/quadratic Beziers or sampled polyline points matching the actual function/shape), properly proportioned right-angle squares, angle arcs, tick marks, circuit symbols (resistors, capacitors, voltage sources, grounds), balanced free-body arrows, clean node boxes, and clear legends when multiple series appear.
5. Exam Fairness:
   - Do NOT write or highlight the final answer inside the diagram! Only show the given information, axes, setup, or unlabeled target ("?", "x", "θ") as appropriate for the exam question.
6. Technical Safety & Constraints:
   - Inline presentation attributes only (fill, stroke, stroke-width, stroke-dasharray, font-size, font-family, text-anchor, dominant-baseline).
   - NO <script>, NO <style>, NO <foreignObject>, NO external URLs/images/fonts, NO event handlers.
   - Keep the SVG compact, crisp, and well-formed XML (< 16 KB).`;

  const userPrompt = [
    `Topic: ${input.topic || 'Course Concept'}`,
    `Difficulty: ${input.difficulty.toUpperCase()}`,
    `Exam Question: ${input.prompt}`,
    input.diagramCaption ? `Suggested caption: ${input.diagramCaption}` : '',
    input.diagramSpec ? `Diagram blueprint: ${input.diagramSpec}` : '',
    'Generate a clean, accurate, publication-grade SVG diagram for this question. Return JSON with caption, alt, and svg.',
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: systemInstruction,
    input: userPrompt,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: DIAGRAM_JSON_SCHEMA,
    },
    store: false,
  });

  const parsed = parseJsonResponse<{ caption?: string; alt?: string; svg?: string }>(
    interaction.output_text,
    'generating question diagram',
  );

  const sanitized = sanitizeSvgDiagram(parsed.svg);
  if (!sanitized) {
    throw new Error('Could not produce a valid diagram for this question. Please try again.');
  }

  return {
    svg: sanitized,
    caption:
      (parsed.caption ?? input.diagramCaption ?? `Diagram for ${input.topic || 'question'}`)
        .trim()
        .slice(0, 220),
    alt: (parsed.alt ?? parsed.caption ?? `Academic diagram illustrating ${input.topic}`)
      .trim()
      .slice(0, 200),
  };
}


