import { useState, type FormEvent } from 'react';
import type { InningsSummary } from '../types.ts';

interface AskPanelProps {
  matchId: string;
  summaries: InningsSummary[];
}

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'Best bowling figures?',
  'Current partnership?',
];

interface SpeechRecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AskPanel({ matchId, summaries }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const speechSupported = Boolean(getSpeechRecognitionCtor());

  const askQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;

    setQuestion(trimmed);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        setError(data.error || 'Could not answer question');
        return;
      }
      setAnswer(data.answer);
    } catch {
      setError('Network error asking the match.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(question);
  };

  const handleVoiceAsk = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || listening) return;

    const recognition = new Ctor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setError(null);

    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setQuestion(transcript);
        void askQuestion(transcript);
      }
    };
    recognition.onerror = () => {
      setError('Could not capture voice input.');
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
    };

    recognition.start();
  };

  return (
    <section aria-label="Ask the Match AI" className="space-y-4">
      <div className="rounded-2xl border border-[var(--border-stadium)] bg-[var(--bg-card)] p-4">
        <h3 className="font-display text-base font-bold uppercase tracking-wider text-[var(--text-primary)]">
          Ask the Match
        </h3>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Grounded strictly in live SQL match stats.
        </p>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void askQuestion(q)}
              className="min-h-[44px] rounded-full border border-[var(--border-stadium)] bg-[var(--bg-inset)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent-floodlight)]/60"
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            aria-label="Ask a question about the match"
            placeholder="Ask about score, top scorer, extras..."
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--border-stadium)] bg-[var(--bg-inset)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-pitch)] focus:outline-none"
          />
          {speechSupported && (
            <button
              type="button"
              onClick={handleVoiceAsk}
              disabled={loading || listening}
              aria-label="Voice ask"
              title="Ask with voice"
              className={`min-h-[44px] min-w-[44px] rounded-xl border px-3 py-2 text-sm transition ${
                listening
                  ? 'border-[var(--accent-floodlight)] bg-[var(--accent-floodlight)]/20 text-[var(--accent-floodlight)] animate-pulse'
                  : 'border-[var(--border-stadium)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:border-[var(--accent-floodlight)]/60'
              }`}
            >
              Mic
            </button>
          )}
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="min-h-[44px] rounded-xl bg-[var(--accent-pitch)] px-4 py-2 text-sm font-semibold text-slate-950 hover:opacity-90 disabled:opacity-50"
          >
            {loading ? '...' : 'Ask'}
          </button>
        </form>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-[var(--accent-floodlight)]/35 bg-[var(--accent-floodlight)]/10 px-3 py-2 text-xs text-[var(--accent-floodlight)]"
          >
            {error}
          </p>
        )}

        {answer && !error && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-[var(--accent-pitch)]/35 bg-[var(--accent-pitch)]/10 p-3 text-sm text-[var(--text-primary)]"
          >
            {answer}
          </div>
        )}
      </div>

      {summaries.length > 0 && (
        <div className="rounded-2xl border border-[var(--border-stadium)] bg-[var(--bg-card)] p-4">
          <h3 className="font-display text-base font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Innings Highlights
          </h3>
          <div className="mt-3 space-y-3">
            {summaries.map((s) => (
              <div
                key={s.innings}
                className="rounded-xl border border-[var(--border-stadium)] bg-[var(--bg-inset)] p-3"
              >
                <div className="text-xs font-semibold text-[var(--accent-floodlight)]">
                  Innings {s.innings}
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-300">
                  {s.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
