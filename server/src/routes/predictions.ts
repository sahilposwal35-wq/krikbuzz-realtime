import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { getLeaderboard, isValidBucket } from '../services/predictions.js';

export const predictionsRouter = Router();

interface MatchLockRow {
  id: string;
  status: 'live' | 'completed';
  cycle: number;
  current_innings: number;
  overs_limit: number;
}

predictionsRouter.post(
  '/:id/predictions',
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const matchId = String(req.params.id);
    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = req.body?.bucket;

    if (innings !== 1 && innings !== 2) {
      res.status(400).json({ error: 'innings must be 1 or 2' });
      return;
    }
    if (!Number.isInteger(over) || over < 1) {
      res.status(400).json({ error: 'over must be a positive integer' });
      return;
    }
    if (!isValidBucket(bucket)) {
      res.status(400).json({ error: 'bucket must be 0-5, 6-10, or 11+' });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const matchRes = await client.query<MatchLockRow>(
        'SELECT id, status, cycle, current_innings, overs_limit FROM matches WHERE id = $1 FOR UPDATE',
        [matchId],
      );
      if (matchRes.rows.length === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const match = matchRes.rows[0];
      const startedRes = await client.query<{ max_over: number | null }>(
        `SELECT MAX(over_number)::int AS max_over
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
        [matchId, match.cycle, match.current_innings],
      );
      const maxStartedOver = startedRes.rows[0]?.max_over ?? 0;

      // When the final over of innings 2 is underway or the match just finished, open Over 1 of the next cycle
      const isNextLoop =
        match.status === 'completed' ||
        (match.current_innings === 2 && maxStartedOver >= match.overs_limit);

      const targetCycle = isNextLoop ? match.cycle + 1 : match.cycle;
      const targetInnings = isNextLoop ? 1 : match.current_innings;
      const targetOver = isNextLoop ? 1 : maxStartedOver + 1;

      if (
        innings !== targetInnings ||
        over !== targetOver ||
        over > match.overs_limit
      ) {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: `Predictions are only open for innings ${targetInnings}, over ${targetOver}`,
        });
        return;
      }

      const insertRes = await client.query(
        `INSERT INTO predictions (match_id, user_id, cycle, innings, over_number, bucket)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [matchId, req.user!.id, targetCycle, innings, over, bucket],
      );

      await client.query('COMMIT');
      res.status(201).json({ prediction: insertRes.rows[0] });
    } catch (err: unknown) {
      await client.query('ROLLBACK');
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        res
          .status(409)
          .json({ error: 'Prediction already submitted for this over' });
        return;
      }
      console.error('Prediction error:', err);
      res.status(500).json({ error: 'Internal server error' });
    } finally {
      client.release();
    }
  },
);

predictionsRouter.get('/:id/leaderboard', async (req, res) => {
  const matchId = String(req.params.id);
  try {
    const matchCheck = await pool.query<{ id: string }>(
      'SELECT id FROM matches WHERE id = $1',
      [matchId],
    );
    if (matchCheck.rows.length === 0) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const leaderboard = await getLeaderboard(matchId);
    res.status(200).json({ leaderboard });
  } catch (err) {
    console.error('Leaderboard error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
