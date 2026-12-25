import type { MatchScoreboard, WsConnectionStatus } from '../types.ts';

interface ScoreboardCardProps {
  scoreboard: MatchScoreboard;
  wsStatus: WsConnectionStatus;
}

const STATUS_STYLES: Record<WsConnectionStatus, { label: string; dot: string }> = {
  live: { label: 'LIVE', dot: 'bg-emerald-400 animate-pulse' },
  connecting: { label: 'CONNECTING', dot: 'bg-amber-400' },
  reconnecting: { label: 'RECONNECTING', dot: 'bg-amber-400 animate-pulse' },
  offline: { label: 'OFFLINE', dot: 'bg-rose-400' },
};

export function ScoreboardCard({ scoreboard, wsStatus }: ScoreboardCardProps) {
  const activeInn =
    scoreboard.innings.find((i) => i.innings === scoreboard.currentInnings) ??
    scoreboard.innings[0];
  const firstInn = scoreboard.innings.find((i) => i.innings === 1);
  const badge = STATUS_STYLES[wsStatus];

  const runsNeeded =
    scoreboard.target !== null
      ? Math.max(0, scoreboard.target - activeInn.runs)
      : null;
  const ballsRemaining =
    scoreboard.oversLimit * 6 - activeInn.legalBalls;

  return (
    <section
      aria-label="Live match scoreboard"
      className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-4 sm:p-5 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
            <span className={`h-2 w-2 rounded-full ${badge.dot}`} />
            {badge.label}
          </span>
          <span className="text-xs text-slate-400">
            Cycle #{scoreboard.cycle} · T{scoreboard.oversLimit}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {scoreboard.freeHit && (
            <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-300 border border-amber-500/40">
              FREE HIT
            </span>
          )}
          <span className="text-xs font-medium text-slate-400">
            Innings {scoreboard.currentInnings} of 2
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-white">
            {activeInn.battingTeam}{' '}
            <span className="text-slate-400 font-normal">vs</span>{' '}
            {activeInn.bowlingTeam}
          </h2>
          {scoreboard.currentInnings === 2 && firstInn && (
            <p className="mt-0.5 text-xs text-slate-400">
              {firstInn.battingTeam}: {firstInn.runs}/{firstInn.wickets} ({firstInn.overs} ov)
            </p>
          )}
        </div>

        <div className="text-right tabular-nums" aria-live="polite">
          <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-emerald-400">
            {activeInn.runs}/{activeInn.wickets}
          </div>
          <div className="text-xs sm:text-sm text-slate-300">
            {activeInn.overs} ov · CRR {activeInn.runRate.toFixed(2)}
          </div>
        </div>
      </div>

      {runsNeeded !== null && scoreboard.status === 'live' && (
        <div className="mt-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-1.5 text-xs text-emerald-300">
          Target {scoreboard.target} · Need{' '}
          <span className="font-semibold">{runsNeeded}</span> runs from{' '}
          <span className="font-semibold">{Math.max(0, ballsRemaining)}</span>{' '}
          balls
        </div>
      )}

      {scoreboard.status === 'completed' && (
        <div className="mt-3 rounded-lg bg-indigo-500/15 border border-indigo-500/30 px-3 py-1.5 text-xs font-medium text-indigo-200">
          Match completed — next demo cycle starting shortly
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-800/80 pt-3 text-xs">
        <div className="rounded-lg bg-slate-900/80 p-2">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            Striker
          </div>
          <div className="mt-0.5 font-semibold text-white truncate">
            {scoreboard.striker} *
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 p-2">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            Non-Striker
          </div>
          <div className="mt-0.5 font-medium text-slate-200 truncate">
            {scoreboard.nonStriker}
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 p-2">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            Bowler
          </div>
          <div className="mt-0.5 font-medium text-slate-200 truncate">
            {scoreboard.bowler}
          </div>
        </div>
      </div>
    </section>
  );
}
