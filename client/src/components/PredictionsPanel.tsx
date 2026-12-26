import { useMemo, useState } from 'react';
import type {
  BallRecord,
  LeaderboardEntry,
  MatchScoreboard,
} from '../types.ts';

interface PredictionsPanelProps {
  matchId: string;
  scoreboard: MatchScoreboard;
  balls: BallRecord[];
  leaderboard: LeaderboardEntry[];
  token: string | null;
  onRequireAuth: () => void;
}

const BUCKETS = ['0-5', '6-10', '11+'] as const;
type Bucket = (typeof BUCKETS)[number];

export function PredictionsPanel({
  matchId,
  scoreboard,
  balls,
  leaderboard,
  token,
  onRequireAuth,
}: PredictionsPanelProps) {
  const [selectedBucket, setSelectedBucket] = useState<Bucket | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [submittedKey, setSubmittedKey] = useState<string | null>(null);

  const maxStartedOver = useMemo(
    () =>
      balls
        .filter(
          (b) =>
            b.cycle === scoreboard.cycle &&
            b.innings === scoreboard.currentInnings,
        )
        .reduce((max, b) => Math.max(max, b.over_number), 0),
    [balls, scoreboard.cycle, scoreboard.currentInnings],
  );
  const nextOver = maxStartedOver + 1;
  const isNextLoop =
    scoreboard.status === 'completed' ||
    (scoreboard.currentInnings === 2 && nextOver > scoreboard.oversLimit);

  const targetCycle = isNextLoop ? scoreboard.cycle + 1 : scoreboard.cycle;
  const targetInnings = isNextLoop ? 1 : scoreboard.currentInnings;
  const targetOver = isNextLoop ? 1 : nextOver;
  const isWindowOpen = targetOver <= scoreboard.oversLimit;
  const currentKey = `${targetCycle}-${targetInnings}-${targetOver}`;
  const alreadySubmitted = submittedKey === currentKey;

  const submitPrediction = async (bucket: Bucket) => {
    if (!token) {
      onRequireAuth();
      return;
    }
    setSelectedBucket(bucket);
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          innings: targetInnings,
          over: targetOver,
          bucket,
        }),
      });
      const data = (await res.json()) as { error?: string };

      if (!res.ok) {
        setFeedback({
          type: 'err',
          text: data.error || 'Could not submit prediction',
        });
        return;
      }

      setSubmittedKey(currentKey);
      setFeedback({
        type: 'ok',
        text: `Locked "${bucket}" for ${isNextLoop ? 'Next Loop · ' : ''}Innings ${targetInnings}, Over ${targetOver}.`,
      });
    } catch {
      setFeedback({ type: 'err', text: 'Network error submitting prediction.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Over predictions and leaderboard"
      className="space-y-4"
    >
      <div className="rounded-2xl border border-[var(--border-stadium)] bg-[var(--bg-card)] p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Predict Next Over
          </h3>
          {isWindowOpen ? (
            <span className="rounded-full border border-[var(--accent-pitch)]/35 bg-[var(--accent-pitch)]/15 px-2.5 py-0.5 text-xs font-medium text-[var(--accent-pitch)]">
              {isNextLoop ? 'Next Loop · ' : ''}Inn {targetInnings} · Over {targetOver} Open
            </span>
          ) : (
            <span className="rounded-full bg-[var(--bg-inset)] px-2.5 py-0.5 text-xs text-[var(--text-muted)]">
              Locked
            </span>
          )}
        </div>

        <p className="mt-1.5 text-xs text-[var(--text-muted)]">
          +10 pts exact bucket, +3 pts adjacent. Locks as soon as ball 1 is bowled.
        </p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {BUCKETS.map((bucket) => {
            const active = selectedBucket === bucket && alreadySubmitted;
            return (
              <button
                key={bucket}
                type="button"
                disabled={!isWindowOpen || submitting || alreadySubmitted}
                onClick={() => void submitPrediction(bucket)}
                className={`min-h-[44px] rounded-xl border py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'border-[var(--accent-pitch)] bg-[var(--accent-pitch)] text-slate-950'
                    : 'border-[var(--border-stadium)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:border-[var(--accent-floodlight)]/60 disabled:opacity-50'
                }`}
              >
                {bucket} runs
              </button>
            );
          })}
        </div>

        {!token && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-3 inline-flex min-h-[44px] items-center text-xs font-medium text-[var(--accent-floodlight)] hover:underline"
          >
            Sign in to submit predictions
          </button>
        )}

        {feedback && (
          <p
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`mt-3 rounded-lg px-3 py-2 text-xs ${
              feedback.type === 'ok'
                ? 'border border-[var(--accent-pitch)]/35 bg-[var(--accent-pitch)]/10 text-[var(--accent-pitch)]'
                : 'border border-[var(--accent-floodlight)]/35 bg-[var(--accent-floodlight)]/10 text-[var(--accent-floodlight)]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      <div className="rounded-2xl border border-[var(--border-stadium)] bg-[var(--bg-card)] p-4">
        <h3 className="font-display text-base font-bold uppercase tracking-wider text-[var(--text-primary)]">
          Live Leaderboard
        </h3>

        {leaderboard.length === 0 ? (
          <p className="mt-4 py-4 text-center text-xs text-slate-400">
            No predictions scored yet. Pick a bucket above!
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-2">Fan</th>
                  <th className="py-2 pr-2 text-right">Scored</th>
                  <th className="py-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 tabular-nums">
                {leaderboard.map((row, idx) => (
                  <tr key={row.user_id} className="text-slate-200">
                    <td className="py-2 pr-2 font-mono text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2 pr-2 font-medium truncate max-w-[10rem]">
                      {row.name}
                    </td>
                    <td className="py-2 pr-2 text-right text-slate-400">
                      {row.scored_predictions}/{row.total_predictions}
                    </td>
                    <td className="py-2 text-right font-bold text-emerald-400">
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
