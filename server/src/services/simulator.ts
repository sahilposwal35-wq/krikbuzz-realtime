import type { PoolClient } from 'pg';
import { pool } from '../db.js';
import {
  computeMatchState,
  generateNextDemoBall,
  type BallRecord,
  type MatchState,
} from '../engine/cricket.js';
import { broadcastMatchEvent } from '../ws/hub.js';
import { getLeaderboard, scoreOverPredictions } from './predictions.js';
import {
  scheduleBallCommentary,
  scheduleInningsSummary,
} from './commentary.js';

export class MatchNotFoundError extends Error {
  constructor(matchId: string) {
    super(`Match not found: ${matchId}`);
    this.name = 'MatchNotFoundError';
  }
}

interface MatchRow {
  id: string;
  team_a: string;
  team_b: string;
  status: 'live' | 'completed';
  cycle: number;
  current_innings: number;
  current_over: number;
  last_seq: number;
  overs_limit: number;
}

export async function ensureDemoMatchExists(): Promise<void> {
  await pool.query(
    `INSERT INTO matches (id, team_a, team_b, status, cycle, current_innings, current_over, last_seq, overs_limit)
     VALUES ('demo', 'India', 'Australia', 'live', 1, 1, 1, 0, 5)
     ON CONFLICT (id) DO NOTHING`,
  );
}

export async function deliverBalls(
  matchId: string,
  count = 1,
): Promise<{ balls: BallRecord[]; match: MatchState }> {
  const client = await pool.connect();
  const insertedBalls: BallRecord[] = [];
  const completedInnings: Array<{
    cycle: number;
    innings: number;
    battingTeam: string;
  }> = [];
  let latestState!: MatchState;
  let leaderboardUpdated = false;

  try {
    await client.query('BEGIN');

    const matchRes = await client.query<MatchRow>(
      'SELECT * FROM matches WHERE id = $1 FOR UPDATE',
      [matchId],
    );
    if (matchRes.rows.length === 0) {
      throw new MatchNotFoundError(matchId);
    }

    let match = matchRes.rows[0];
    let cycle = match.cycle;
    let lastSeq = match.last_seq;

    if (match.status === 'completed') {
      cycle += 1;
      await client.query(
        `UPDATE matches
         SET cycle = $2, status = 'live', current_innings = 1, current_over = 1
         WHERE id = $1`,
        [matchId, cycle],
      );
      match = {
        ...match,
        cycle,
        status: 'live',
        current_innings: 1,
        current_over: 1,
      };
    }

    const ballsRes = await client.query<BallRecord>(
      `SELECT * FROM balls
       WHERE match_id = $1 AND cycle = $2
       ORDER BY seq ASC`,
      [matchId, cycle],
    );
    const cycleBalls = [...ballsRes.rows];

    for (let i = 0; i < count; i++) {
      let currentState = computeMatchState(
        {
          matchId: match.id,
          teamA: match.team_a,
          teamB: match.team_b,
          cycle,
          oversLimit: match.overs_limit,
          lastSeq,
        },
        cycleBalls,
      );

      if (currentState.status === 'completed') {
        cycle += 1;
        cycleBalls.length = 0;
        currentState = computeMatchState(
          {
            matchId: match.id,
            teamA: match.team_a,
            teamB: match.team_b,
            cycle,
            oversLimit: match.overs_limit,
            lastSeq,
          },
          cycleBalls,
        );
      }

      lastSeq += 1;
      const nextBall = generateNextDemoBall(
        currentState,
        lastSeq,
        cycleBalls.length,
      );

      const insertRes = await client.query<BallRecord>(
        `INSERT INTO balls (
           match_id, seq, cycle, innings, over_number, ball_in_over, is_legal,
           batter, non_striker, bowler, runs_batter, runs_extras, extra_type,
           is_wicket, wicket_type, player_out
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING *`,
        [
          nextBall.match_id,
          nextBall.seq,
          nextBall.cycle,
          nextBall.innings,
          nextBall.over_number,
          nextBall.ball_in_over,
          nextBall.is_legal,
          nextBall.batter,
          nextBall.non_striker,
          nextBall.bowler,
          nextBall.runs_batter,
          nextBall.runs_extras,
          nextBall.extra_type,
          nextBall.is_wicket,
          nextBall.wicket_type,
          nextBall.player_out,
        ],
      );

      const savedBall = insertRes.rows[0];
      insertedBalls.push(savedBall);
      cycleBalls.push(savedBall);

      latestState = computeMatchState(
        {
          matchId: match.id,
          teamA: match.team_a,
          teamB: match.team_b,
          cycle,
          oversLimit: match.overs_limit,
          lastSeq,
        },
        cycleBalls,
      );

      const innState = latestState.innings.find(
        (inn) => inn.innings === savedBall.innings,
      );
      const isOverEnd = savedBall.is_legal && savedBall.ball_in_over === 6;
      if (isOverEnd || innState?.isComplete) {
        const scored = await scoreOverPredictions(
          client,
          matchId,
          savedBall.cycle,
          savedBall.innings,
          savedBall.over_number,
        );
        if (scored) {
          leaderboardUpdated = true;
        }
      }
      if (innState?.isComplete) {
        completedInnings.push({
          cycle: savedBall.cycle,
          innings: savedBall.innings,
          battingTeam: innState.battingTeam,
        });
      }
    }

    await client.query(
      `UPDATE matches
       SET cycle = $2,
           status = $3,
           current_innings = $4,
           current_over = $5,
           last_seq = $6
       WHERE id = $1`,
      [
        matchId,
        latestState.cycle,
        latestState.status,
        latestState.currentInnings,
        latestState.currentOver,
        latestState.lastSeq,
      ],
    );

    await client.query('COMMIT');

    for (const ball of insertedBalls) {
      await broadcastMatchEvent(matchId, {
        type: 'ball',
        ...ball,
      });
      scheduleBallCommentary(matchId, ball);
    }

    for (const doneInn of completedInnings) {
      scheduleInningsSummary(
        matchId,
        doneInn.cycle,
        doneInn.innings,
        doneInn.battingTeam,
      );
    }

    if (leaderboardUpdated) {
      const leaderboard = await getLeaderboard(matchId);
      await broadcastMatchEvent(matchId, {
        type: 'leaderboard',
        leaderboard,
      });
    }

    return { balls: insertedBalls, match: latestState };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const ADVISORY_LOCK_KEY = 424242;
let simulatorTimer: NodeJS.Timeout | null = null;
let lockClient: PoolClient | null = null;

export async function startDemoSimulator(intervalMs = 3000): Promise<boolean> {
  await ensureDemoMatchExists();

  if (simulatorTimer) {
    return true;
  }

  lockClient = await pool.connect();
  const res = await lockClient.query<{ locked: boolean }>(
    'SELECT pg_try_advisory_lock($1) AS locked',
    [ADVISORY_LOCK_KEY],
  );

  if (!res.rows[0]?.locked) {
    lockClient.release();
    lockClient = null;
    console.log('Demo simulator advisory lock held by another instance.');
    return false;
  }

  lockClient.on('error', (err) => {
    console.error('Simulator advisory lock client error:', err.message);
  });

  simulatorTimer = setInterval(() => {
    deliverBalls('demo', 1).catch((err) => {
      console.error('Demo simulator tick error:', err);
    });
  }, intervalMs);

  console.log(`Demo simulator started (tick every ${intervalMs}ms).`);
  return true;
}

export async function stopDemoSimulator(): Promise<void> {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
  if (lockClient) {
    try {
      await lockClient.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
    } catch {
      // Ignore unlock errors during shutdown
    }
    lockClient.release();
    lockClient = null;
  }
}
