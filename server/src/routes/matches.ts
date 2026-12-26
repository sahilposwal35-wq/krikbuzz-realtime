import { Router } from 'express';
import { pool } from '../db.js';
import { computeMatchState, type BallRecord } from '../engine/cricket.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { deliverBalls, MatchNotFoundError } from '../services/simulator.js';

export const matchesRouter = Router();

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
  created_at: string;
}

matchesRouter.get('/', async (_req, res) => {
  try {
    const matchRes = await pool.query<MatchRow>(
      'SELECT * FROM matches ORDER BY created_at ASC',
    );

    const matches = await Promise.all(
      matchRes.rows.map(async (m) => {
        const ballsRes = await pool.query<BallRecord>(
          `SELECT * FROM balls
           WHERE match_id = $1 AND cycle = $2
           ORDER BY seq ASC`,
          [m.id, m.cycle],
        );
        const scoreboard = computeMatchState(
          {
            matchId: m.id,
            teamA: m.team_a,
            teamB: m.team_b,
            cycle: m.cycle,
            oversLimit: m.overs_limit,
            lastSeq: m.last_seq,
          },
          ballsRes.rows,
        );
        return {
          ...m,
          scoreboard,
        };
      }),
    );

    res.status(200).json({ matches });
  } catch (err) {
    console.error('Error fetching matches:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

matchesRouter.get('/:id/balls', async (req, res) => {
  const matchId = String(req.params.id);
  const rawSince = req.query.since;
  let since = 0;

  if (rawSince !== undefined) {
    const parsed = Number(rawSince);
    if (!Number.isInteger(parsed) || parsed < 0) {
      res.status(400).json({ error: 'since must be a non-negative integer' });
      return;
    }
    since = parsed;
  }

  try {
    const matchCheck = await pool.query<{ id: string }>(
      'SELECT id FROM matches WHERE id = $1',
      [matchId],
    );
    if (matchCheck.rows.length === 0) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    res.status(200).setHeader('Content-Type', 'application/json; charset=utf-8');
    res.write('{"balls":[');

    let first = true;
    let cursor = since;
    const pageSize = 500;

    while (true) {
      const page = await pool.query<BallRecord>(
        `SELECT * FROM balls
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC
         LIMIT $3`,
        [matchId, cursor, pageSize],
      );
      if (page.rows.length === 0) break;

      for (const row of page.rows) {
        res.write((first ? '' : ',') + JSON.stringify(row));
        first = false;
        cursor = row.seq;
      }
      if (page.rows.length < pageSize) break;
    }

    res.end(']}');
  } catch (err) {
    console.error('Error fetching balls:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    } else {
      res.end();
    }
  }
});

matchesRouter.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  const matchId = String(req.params.id);
  const rawCount = req.body?.balls;
  const count = rawCount === undefined ? 1 : Number(rawCount);

  if (!Number.isInteger(count) || count < 1 || count > 50) {
    res.status(400).json({ error: 'balls must be an integer between 1 and 50' });
    return;
  }

  try {
    const result = await deliverBalls(matchId, count);
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof MatchNotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    console.error('Simulate error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
