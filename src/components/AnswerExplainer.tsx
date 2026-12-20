import { useState, type FormEvent } from 'react';
import { AlertCircle, BookOpenCheck, Loader2, Send } from 'lucide-react';
import type { ExamQuestion, ExplainMessage } from '../types/exam';
import { MathText } from './MathText';

interface AnswerExplainerProps {
  question: ExamQuestion;
}

export function AnswerExplainer({ question }: AnswerExplainerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ExplainMessage[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quickPrompts =
    question.type === 'mcq'
      ? [
          { label: 'Step by step', prompt: 'Walk me through why the correct answer is right, step by step.' },
          { label: 'Simple analogy', prompt: 'Explain this concept using a simple everyday analogy.' },
          {
            label: 'Why other choices fail',
            prompt: 'Explain clearly why each of the other multiple-choice options is incorrect.',
          },
          { label: 'Exam tip', prompt: 'Give me a short memorable tip so I get similar questions right next time.' },
        ]
      : [
          { label: 'Step by step', prompt: 'Break down the model answer into clear step-by-step reasoning.' },
          { label: 'Simple analogy', prompt: 'Explain the core concept behind this answer using a simple analogy.' },
          {
            label: 'How to earn full marks',
            prompt: 'Explain what an examiner looks for to award full points based on the rubric.',
          },
          { label: 'Common mistake', prompt: 'What common mistake do students make on this question and how can I avoid it?' },
        ];

  const askTutor = async (textToAsk: string) => {
    const trimmed = textToAsk.trim();
    if (!trimmed || isLoading) return;

    setIsOpen(true);
    setError(null);
    setIsLoading(true);
    const nextHistory: ExplainMessage[] = [...messages, { role: 'user', text: trimmed }];
    setMessages(nextHistory);
    setCustomInput('');

    try {
      const res = await fetch('/api/explain-answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: question.prompt,
          difficulty: question.difficulty,
          type: question.type,
          topic: question.topic,
          sourceHint: question.sourceHint,
          options: question.options,
          correctAnswer: question.correctAnswer,
          baseExplanation: question.explanation,
          rubric: question.rubric,
          userQuestion: trimmed,
          history: messages.slice(-6),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate an explanation right now.');
      }
      setMessages([...nextHistory, { role: 'assistant', text: String(data.explanation || '') }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach the explanation service.');
      setMessages(messages);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    askTutor(customInput);
  };

  return (
    <div className="pt-3 border-t border-violet-300/15 print:hidden">
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-300 hover:text-violet-200 cursor-pointer transition-colors"
        >
          <BookOpenCheck className="w-3.5 h-3.5" />
          Explain this answer with AI Tutor
        </button>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-violet-100 flex items-center gap-1.5">
              <BookOpenCheck className="w-3.5 h-3.5 text-violet-400" />
              AI Answer Tutor
            </p>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-xs text-[#948BB0] hover:text-white cursor-pointer"
            >
              Collapse
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {quickPrompts.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => askTutor(item.prompt)}
                disabled={isLoading}
                className="btn-ghost-dark px-2.5 py-1.5 text-xs font-medium rounded-md disabled:opacity-50 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>

          {messages.length > 0 && (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`rounded-md p-3 text-xs leading-relaxed whitespace-pre-line ${
                    msg.role === 'user'
                      ? 'bg-violet-600/20 text-violet-50 border border-violet-400/30 ml-6'
                      : 'bg-[#0C0A14] text-[#DDD6F3] border border-violet-300/15 mr-2'
                  }`}
                >
                  <p className="font-semibold text-[11px] text-violet-300/80 mb-1">
                    {msg.role === 'user' ? 'You asked' : 'Tutor explanation'}
                  </p>
                  <MathText text={msg.text} />
                </div>
              ))}
              {isLoading && (
                <div className="flex items-center gap-2 text-xs text-[#A9A0C4] py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
                  Writing explanation…
                </div>
              )}
            </div>
          )}

          {isLoading && messages.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-[#A9A0C4] py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
              Writing explanation…
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-md border border-rose-400/35 bg-rose-500/12 text-xs text-rose-200 flex items-start gap-2"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Ask a follow-up question about this answer…"
              maxLength={500}
              disabled={isLoading}
              aria-label="Ask AI tutor a follow-up question"
              className="input-obsidian flex-1 px-3 py-2 text-xs rounded-md disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={isLoading || !customInput.trim()}
              aria-label="Send follow-up question"
              className="btn-violet px-3 py-2 text-xs font-medium rounded-md inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Ask
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
