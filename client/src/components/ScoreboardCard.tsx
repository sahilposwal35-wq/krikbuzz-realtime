import { useMemo } from 'react';
import type { BallRecord, MatchScoreboard, WsConnectionStatus } from '../types.ts';

interface ScoreboardCardProps {
  scoreboard: MatchScoreboard;
  wsStatus: WsConnectionStatus;
  balls: BallRecord[];
}

function getCircleMeta(ball: BallRecord): {
  label: string;
  title: string;
  classes: string;
  isEvent: boolean;
} {
  if (ball.is_wicket) {
    return {
      label: 'W',
      title: `Wicket (${ball.wicket_type || 'out'})`,
      classes: 'border-[var(--accent-wicket)] bg-[var(--accent-wicket)] text-white',
      isEvent: true,
    };
  }
  if (ball.extra_type === 'WD' || ball.extra_type === 'NB') {
    return {
      label: ball.extra_type,
      title: `${ball.extra_type} (${ball.runs_batter + ball.runs_extras} runs)`,
      classes:
        'border-[var(--accent-floodlight)]/50 bg-[var(--accent-floodlight)]/15 text-[var(--accent-floodlight)]',
      isEvent: false,
    };
  }
  if (ball.extra_type === 'B' || ball.extra_type === 'LB') {
    return {
      label: `${ball.runs_extras}${ball.extra_type}`,
      title: `${ball.runs_extras} ${ball.extra_type}`,
      classes:
        'border-[var(--accent-pitch)]/50 bg-[var(--accent-pitch)]/15 text-[var(--accent-pitch)]',
      isEvent: false,
    };
  }
  if (ball.runs_batter === 6) {
    return {
      label: '6',
      title: 'Six',
      classes: 'border-[var(--accent-floodlight)] bg-[var(--accent-floodlight)] text-slate-950',
      isEvent: true,
    };
  }
  if (ball.runs_batter === 4) {
    return {
      label: '4',
      title: 'Four',
      classes:
        'border-[var(--accent-floodlight)] bg-[var(--accent-floodlight)]/20 text-[var(--accent-floodlight)]',
      isEvent: true,
    };
  }
  if (ball.runs_batter === 0) {
    return {
      label: '.',
      title: 'Dot ball',
      classes: 'border-[var(--border-stadium)] bg-[var(--bg-inset)] text-[var(--text-muted)]',
      isEvent: false,
    };
  }
  return {
    label: String(ball.runs_batter),
    title: `${ball.runs_batter} run${ball.runs_batter === 1 ? '' : 's'}`,
    classes: 'border-[var(--border-stadium)] bg-[var(--bg-inset)] text-[var(--text-primary)]',
    isEvent: false,
  };
}

const STATUS_META: Record<WsConnectionStatus, { label: string; dotColor: string }> = {
  live: { label: 'LIVE', dotColor: 'var(--accent-pitch)' },
  connecting: { label: 'CONNECTING', dotColor: 'var(--accent-floodlight)' },
  reconnecting: { label: 'RECONNECTING', dotColor: 'var(--accent-floodlight)' },
  offline: { label: 'OFFLINE', dotColor: 'var(--text-muted)' },
};

export function ScoreboardCard({
  scoreboard,
  wsStatus,
  balls,
}: ScoreboardCardProps) {
  const activeInn =
    scoreboard.innings.find((i) => i.innings === scoreboard.currentInnings) ??
    scoreboard.innings[0];
  const firstInn = scoreboard.innings.find((i) => i.innings === 1);
  const badge = STATUS_META[wsStatus];

  const overBalls = useMemo(
    () =>
      balls
        .filter(
          (b) =>
            b.cycle === scoreboard.cycle &&
            b.innings === scoreboard.currentInnings &&
            b.over_number === scoreboard.currentOver,
        )
        .sort((a, b) => a.seq - b.seq),
    [balls, scoreboard.cycle, scoreboard.currentInnings, scoreboard.currentOver],
  );
  const legalInOver = overBalls.filter((b) => b.is_legal).length;
  const remainingSlots = Math.max(0, 6 - legalInOver);

  const runsNeeded =
    scoreboard.target !== null
      ? Math.max(0, scoreboard.target - activeInn.runs)
      : null;
  const ballsRemaining = scoreboard.oversLimit * 6 - activeInn.legalBalls;

  return (
    <section
      aria-label="Live match scoreboard"
      className="rounded-2xl border border-[var(--border-stadium)] bg-gradient-to-br from-[var(--bg-pitch)] via-[var(--bg-card)] to-[var(--bg-stadium)] p-4 sm:p-6 shadow-2xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-stadium)] bg-[var(--bg-inset)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
            <span
              className={`h-2 w-2 rounded-full ${wsStatus === 'live' ? 'animate-pulse' : ''}`}
              style={{ backgroundColor: badge.dotColor }}
            />
            {badge.label}
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            Cycle #{scoreboard.cycle} · T{scoreboard.oversLimit}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {scoreboard.freeHit && (
            <span className="rounded-full border border-[var(--accent-floodlight)]/40 bg-[var(--accent-floodlight)]/15 px-2.5 py-0.5 text-xs font-bold text-[var(--accent-floodlight)]">
              FREE HIT
            </span>
          )}
          <span className="text-xs font-medium text-[var(--text-muted)]">
            Innings {scoreboard.currentInnings} of 2
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-4">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-wide text-[var(--text-primary)]">
            {activeInn.battingTeam}{' '}
            <span className="font-normal text-[var(--text-muted)]">vs</span>{' '}
            {activeInn.bowlingTeam}
          </h2>
          {scoreboard.currentInnings === 2 && firstInn && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {firstInn.battingTeam}: {firstInn.runs}/{firstInn.wickets} ({firstInn.overs} ov)
            </p>
          )}
        </div>

        <div className="text-right tabular-nums" aria-live="polite">
          <div className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-[var(--accent-floodlight)]">
            {activeInn.runs}/{activeInn.wickets}
          </div>
          <div className="text-xs sm:text-sm text-[var(--text-primary)]">
            {activeInn.overs} ov · CRR {activeInn.runRate.toFixed(2)}
          </div>
        </div>
      </div>

      {wsStatus === 'reconnecting' && (
        <div
          role="status"
          className="mt-3 rounded-lg border border-[var(--accent-floodlight)]/35 bg-[var(--accent-floodlight)]/10 px-3 py-2 text-xs text-[var(--accent-floodlight)]"
        >
          Reconnecting to live feed. Missed deliveries will replay automatically.
        </div>
      )}

      {wsStatus === 'offline' && (
        <div
          role="status"
          className="mt-3 rounded-lg border border-[var(--border-stadium)] bg-[var(--bg-inset)] px-3 py-2 text-xs text-[var(--text-muted)]"
        >
          You are offline. Showing the last saved scorecard.
        </div>
      )}

      {runsNeeded !== null && scoreboard.status === 'live' && (
        <div className="mt-3 rounded-lg border border-[var(--accent-pitch)]/30 bg-[var(--accent-pitch)]/10 px-3 py-1.5 text-xs text-[var(--text-primary)]">
          Target {scoreboard.target} · Need{' '}
          <span className="font-semibold text-[var(--accent-floodlight)]">{runsNeeded}</span> runs
          from <span className="font-semibold">{Math.max(0, ballsRemaining)}</span> balls
        </div>
      )}

      {scoreboard.status === 'completed' && (
        <div className="mt-3 rounded-lg border border-[var(--accent-floodlight)]/35 bg-[var(--accent-floodlight)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent-floodlight)]">
          Match complete. Next innings cycle starting shortly.
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--border-stadium)] pt-3 text-xs">
        <div className="rounded-lg bg-[var(--bg-inset)] p-2.5">
          <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Striker
          </div>
          <div className="mt-0.5 font-semibold text-[var(--text-primary)] truncate">
            {scoreboard.striker} *
          </div>
        </div>
        <div className="rounded-lg bg-[var(--bg-inset)] p-2.5">
          <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Non-Striker
          </div>
          <div className="mt-0.5 font-medium text-[var(--text-primary)] truncate">
            {scoreboard.nonStriker}
          </div>
        </div>
        <div className="rounded-lg bg-[var(--bg-inset)] p-2.5">
          <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Bowler
          </div>
          <div className="mt-0.5 font-medium text-[var(--text-primary)] truncate">
            {scoreboard.bowler}
          </div>
        </div>
      </div>

      <div
        className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-stadium)] pt-3"
        aria-label={`Over ${scoreboard.currentOver} deliveries`}
      >
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Over {scoreboard.currentOver}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {overBalls.map((ball) => {
            const meta = getCircleMeta(ball);
            const highlight = meta.isEvent && ball.seq === scoreboard.lastSeq;
            return (
              <span
                key={ball.seq}
                title={meta.title}
                aria-label={meta.title}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold tabular-nums ${meta.classes} ${
                  highlight ? 'ball-highlight' : ''
                }`}
              >
                {meta.label}
              </span>
            );
          })}
          {Array.from({ length: remainingSlots }).map((_, idx) => (
            <span
              key={`empty-${idx}`}
              aria-hidden="true"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-[var(--border-stadium)] text-xs text-[var(--text-muted)]"
            />
          ))}
        </div>
      </div>
    </section>
  );
}
