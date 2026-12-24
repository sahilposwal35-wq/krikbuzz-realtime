import type { PoolClient } from 'pg';
import { pool } from '../db.js';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface LeaderboardEntry {
  user_id: string;
  name: string;
  points: number;
  scored_predictions: number;
  total_predictions: number;
}

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export function isValidBucket(value: unknown): value is PredictionBucket {
  return value === '0-5' || value === '6-10' || value === '11+';
}

export function getBucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function calculatePredictionPoints(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actual]);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export async function scoreOverPredictions(
  client: PoolClient,
  matchId: string,
  cycle: number,
  innings: number,
  overNumber: number,
): Promise<boolean> {
  const pendingRes = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM predictions
     WHERE match_id = $1
       AND cycle = $2
       AND innings = $3
       AND over_number = $4
       AND points_awarded IS NULL`,
    [matchId, cycle, innings, overNumber],
  );

  if ((pendingRes.rows[0]?.count ?? 0) === 0) {
    return false;
  }

  const runsRes = await client.query<{ total_runs: number }>(
    `SELECT COALESCE(SUM(runs_batter + runs_extras), 0)::int AS total_runs
     FROM balls
     WHERE match_id = $1
       AND cycle = $2
       AND innings = $3
       AND over_number = $4`,
    [matchId, cycle, innings, overNumber],
  );

  const totalRuns = runsRes.rows[0]?.total_runs ?? 0;
  const actualBucket = getBucketForRuns(totalRuns);

  const p0 = calculatePredictionPoints('0-5', actualBucket);
  const p1 = calculatePredictionPoints('6-10', actualBucket);
  const p2 = calculatePredictionPoints('11+', actualBucket);

  await client.query(
    `UPDATE predictions
     SET points_awarded = CASE bucket
       WHEN '0-5' THEN $5::int
       WHEN '6-10' THEN $6::int
       WHEN '11+' THEN $7::int
       ELSE 0
     END
     WHERE match_id = $1
       AND cycle = $2
       AND innings = $3
       AND over_number = $4
       AND points_awarded IS NULL`,
    [matchId, cycle, innings, overNumber, p0, p1, p2],
  );

  return true;
}

export async function getLeaderboard(
  matchId: string,
): Promise<LeaderboardEntry[]> {
  const res = await pool.query<LeaderboardEntry>(
    `SELECT
       u.id AS user_id,
       u.name,
       COALESCE(SUM(p.points_awarded), 0)::int AS points,
       COUNT(*) FILTER (WHERE p.points_awarded IS NOT NULL)::int AS scored_predictions,
       COUNT(*)::int AS total_predictions
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY points DESC, scored_predictions DESC, u.name ASC`,
    [matchId],
  );
  return res.rows;
}
