import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatMessage } from '../types.ts';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  token: string | null;
  onRequireAuth: () => void;
}

export function ChatPanel({
  matchId,
  messages,
  token,
  onRequireAuth,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);

    try {
      const res = await fetch(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: trimmed }),
      });

      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        if (res.status === 429) {
          setError('Slow down! Max 5 messages every 10 seconds.');
        } else if (res.status === 422) {
          setError('Message blocked by moderation.');
        } else {
          setError(data.error || 'Failed to send message');
        }
        return;
      }

      setText('');
    } catch {
      setError('Network error sending message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live fan chat"
      className="flex flex-col rounded-2xl border border-[var(--border-stadium)] bg-[var(--bg-card)] p-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-display text-base font-bold uppercase tracking-wider text-[var(--text-primary)]">
          Fan Chat
        </h3>
        <span className="text-xs text-[var(--text-muted)]">5 msgs / 10s</span>
      </div>

      <ul
        ref={listRef}
        className="mt-3 h-64 space-y-2 overflow-y-auto rounded-xl border border-[var(--border-stadium)] bg-[var(--bg-inset)] p-3"
      >
        {messages.length === 0 ? (
          <li className="py-12 text-center text-xs text-[var(--text-muted)]">
            No messages yet. Start the match banter!
          </li>
        ) : (
          messages.map((msg) => (
            <li key={msg.id} className="text-sm leading-snug">
              <span className="font-semibold text-[var(--accent-pitch)]">
                {msg.user_name}:{' '}
              </span>
              <span className="text-[var(--text-primary)] break-words">{msg.text}</span>
            </li>
          ))
        )}
      </ul>

      {error && (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-[var(--accent-floodlight)]/35 bg-[var(--accent-floodlight)]/10 px-3 py-1.5 text-xs text-[var(--accent-floodlight)]"
        >
          {error}
        </p>
      )}

      {token ? (
        <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            aria-label="Chat message"
            placeholder="Say something about the match..."
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--border-stadium)] bg-[var(--bg-inset)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-pitch)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="min-h-[44px] rounded-xl bg-[var(--accent-pitch)] px-4 py-2 text-sm font-semibold text-slate-950 hover:opacity-90 disabled:opacity-50"
          >
            {sending ? '...' : 'Send'}
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-3 min-h-[44px] w-full rounded-xl border border-[var(--border-stadium)] bg-[var(--bg-inset)] py-2 text-xs font-semibold text-[var(--accent-floodlight)] hover:border-[var(--accent-floodlight)]/60"
        >
          Sign in to join fan chat
        </button>
      )}
    </section>
  );
}
