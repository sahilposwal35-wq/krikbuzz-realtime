import { useMemo } from 'react';
import type { BallRecord } from '../types.ts';

interface BallFeedProps {
  balls: BallRecord[];
  cycle: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function getBallBadge(ball: BallRecord): { label: string; style: string } {
  if (ball.is_wicket) {
    return {
      label: 'W',
      style: 'bg-[var(--accent-wicket)] text-white border-[var(--accent-wicket)]',
    };
  }
  if (ball.extra_type === 'WD') {
    return {
      label: `${ball.runs_extras}WD`,
      style: 'bg-[var(--accent-floodlight)]/15 text-[var(--accent-floodlight)] border-[var(--accent-floodlight)]/40',
    };
  }
  if (ball.extra_type === 'NB') {
    return {
      label: `${ball.runs_batter + ball.runs_extras}NB`,
      style: 'bg-[var(--accent-floodlight)]/15 text-[var(--accent-floodlight)] border-[var(--accent-floodlight)]/40',
    };
  }
  if (ball.extra_type === 'B' || ball.extra_type === 'LB') {
    return {
      label: `${ball.runs_extras}${ball.extra_type}`,
      style: 'bg-[var(--accent-pitch)]/15 text-[var(--accent-pitch)] border-[var(--accent-pitch)]/40',
    };
  }
  if (ball.runs_batter === 6) {
    return {
      label: '6',
      style: 'bg-[var(--accent-floodlight)] text-slate-950 border-[var(--accent-floodlight)]',
    };
  }
  if (ball.runs_batter === 4) {
    return {
      label: '4',
      style: 'bg-[var(--accent-floodlight)]/20 text-[var(--accent-floodlight)] border-[var(--accent-floodlight)]/50',
    };
  }
  return {
    label: String(ball.runs_batter),
    style: 'bg-[var(--bg-inset)] text-[var(--text-primary)] border-[var(--border-stadium)]',
  };
}

export function BallFeed({
  balls,
  cycle,
  loading,
  error,
  onRetry,
}: BallFeedProps) {
  const cycleBalls = useMemo(
    () =>
      balls
        .filter((b) => b.cycle === cycle)
        .sort((a, b) => b.seq - a.seq),
    [balls, cycle],
  );

  return (
    <section
      aria-label="Ball by ball commentary"
      className="rounded-2xl border border-[var(--border-stadium)] bg-[var(--bg-card)] p-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-display text-base font-bold uppercase tracking-wider text-[var(--text-primary)]">
          Ball-by-Ball Feed
        </h3>
        <span className="text-xs text-[var(--text-muted)] tabular-nums">
          {cycleBalls.length} deliveries
        </span>
      </div>

      {loading && (
        <div className="mt-4 space-y-2.5" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-14 animate-pulse rounded-xl bg-[var(--bg-inset)]"
            />
          ))}
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-[var(--accent-floodlight)]/35 bg-[var(--accent-floodlight)]/10 p-4 text-center"
        >
          <p className="text-sm text-[var(--accent-floodlight)]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 min-h-[44px] rounded-lg bg-[var(--accent-floodlight)] px-4 py-2 text-xs font-semibold text-slate-950 hover:opacity-90"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && cycleBalls.length === 0 && (
        <p className="mt-6 py-6 text-center text-sm text-[var(--text-muted)]">
          Waiting for the first delivery of this cycle...
        </p>
      )}

      {!loading && !error && cycleBalls.length > 0 && (
        <ul className="mt-3 space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
          {cycleBalls.map((ball) => {
            const badge = getBallBadge(ball);
            return (
              <li
                key={ball.seq}
                className="flex items-start gap-3 rounded-xl border border-[var(--border-stadium)] bg-[var(--bg-inset)] p-3"
              >
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
                    {ball.over_number - 1}.{ball.ball_in_over}
                  </span>
                  <span
                    className={`inline-flex min-w-8 items-center justify-center rounded-md border px-1.5 py-0.5 text-xs font-bold tabular-nums ${badge.style}`}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {ball.bowler} to {ball.batter}
                    </span>
                    <span className="shrink-0 font-mono text-xs text-[var(--text-muted)]">
                      #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[var(--text-primary)]">
                    {ball.commentary ?? 'Delivery recorded...'}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
