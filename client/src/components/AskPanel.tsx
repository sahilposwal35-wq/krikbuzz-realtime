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
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Ask the Match
        </h3>
        <p className="mt-1 text-xs text-slate-400">
          Grounded strictly in live SQL match stats.
        </p>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void askQuestion(q)}
              className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:border-emerald-500/60 hover:text-white"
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
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          {speechSupported && (
            <button
              type="button"
              onClick={handleVoiceAsk}
              disabled={loading || listening}
              aria-label="Voice ask"
              title="Ask with voice"
              className={`rounded-xl border px-3 py-2 text-sm transition ${
                listening
                  ? 'border-rose-400 bg-rose-500/20 text-rose-300 animate-pulse'
                  : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-emerald-500/60 hover:text-white'
              }`}
            >
              🎤
            </button>
          )}
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {loading ? '...' : 'Ask'}
          </button>
        </form>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
          >
            {error}
          </p>
        )}

        {answer && !error && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-100"
          >
            {answer}
          </div>
        )}
      </div>

      {summaries.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Innings Highlights
          </h3>
          <div className="mt-3 space-y-3">
            {summaries.map((s) => (
              <div
                key={s.innings}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-3"
              >
                <div className="text-xs font-semibold text-emerald-400">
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
