import { Router } from 'express';
import { pool } from '../db.js';
import { rateLimitByIp } from '../middleware/rateLimit.js';
import { answerMatchQuestion } from '../services/ask.js';

export const aiRouter = Router();
const askLimiter = rateLimitByIp(30, 60_000, 'ask');

aiRouter.post('/:id/ask', askLimiter, async (req, res) => {
  const matchId = String(req.params.id);
  const question =
    typeof req.body?.question === 'string' ? req.body.question.trim() : '';

  if (!question || question.length > 300) {
    res
      .status(400)
      .json({ error: 'question must be a non-empty string up to 300 characters' });
    return;
  }

  try {
    const answer = await answerMatchQuestion(matchId, question);
    if (answer === null) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    res.status(200).json({ answer });
  } catch (err) {
    console.error('Ask the Match error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

aiRouter.get('/:id/summary', async (req, res) => {
  const matchId = String(req.params.id);
  try {
    const matchRes = await pool.query<{ cycle: number }>(
      'SELECT cycle FROM matches WHERE id = $1',
      [matchId],
    );
    if (matchRes.rows.length === 0) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const summariesRes = await pool.query<{
      innings: number;
      highlights: string[];
      created_at: string;
    }>(
      `SELECT innings, highlights, created_at
       FROM innings_summaries
       WHERE match_id = $1 AND cycle = $2
       ORDER BY innings ASC`,
      [matchId, matchRes.rows[0].cycle],
    );

    res.status(200).json({ summaries: summariesRes.rows });
  } catch (err) {
    console.error('Summary fetch error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});
