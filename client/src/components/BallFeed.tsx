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
      style: 'bg-rose-500 text-white border-rose-400',
    };
  }
  if (ball.extra_type === 'WD') {
    return {
      label: `${ball.runs_extras}WD`,
      style: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    };
  }
  if (ball.extra_type === 'NB') {
    return {
      label: `${ball.runs_batter + ball.runs_extras}NB`,
      style: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    };
  }
  if (ball.extra_type === 'B' || ball.extra_type === 'LB') {
    return {
      label: `${ball.runs_extras}${ball.extra_type}`,
      style: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    };
  }
  if (ball.runs_batter === 6) {
    return {
      label: '6',
      style: 'bg-emerald-500 text-slate-950 border-emerald-400',
    };
  }
  if (ball.runs_batter === 4) {
    return {
      label: '4',
      style: 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50',
    };
  }
  return {
    label: String(ball.runs_batter),
    style: 'bg-slate-800 text-slate-200 border-slate-700',
  };
}

export function BallFeed({
  balls,
  cycle,
  loading,
  error,
  onRetry,
}: BallFeedProps) {
  const cycleBalls = balls
    .filter((b) => b.cycle === cycle)
    .sort((a, b) => b.seq - a.seq);

  return (
    <section
      aria-label="Ball by ball commentary"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Ball-by-Ball Feed
        </h3>
        <span className="text-xs text-slate-400 tabular-nums">
          {cycleBalls.length} deliveries
        </span>
      </div>

      {loading && (
        <div className="mt-4 space-y-2.5" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-14 animate-pulse rounded-xl bg-slate-800/70"
            />
          ))}
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-center"
        >
          <p className="text-sm text-rose-200">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && cycleBalls.length === 0 && (
        <p className="mt-6 py-6 text-center text-sm text-slate-400">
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
                className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/70 p-3"
              >
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {ball.over_number - 1}.{ball.ball_in_over}
                  </span>
                  <span
                    className={`inline-flex min-w-8 items-center justify-center rounded-md border px-1.5 py-0.5 text-xs font-bold tabular-nums ${badge.style}`}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-medium text-slate-200 truncate">
                      {ball.bowler} to {ball.batter}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500">
                      #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-300">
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
