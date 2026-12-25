import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  moderateMessage,
  SlidingWindowRateLimiter,
} from '../services/moderation.js';
import { broadcastMatchEvent } from '../ws/hub.js';

export const chatRouter = Router();

const chatRateLimiter = new SlidingWindowRateLimiter(5, 10_000);

interface ChatMessageRow {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: string;
}

chatRouter.get('/:id/chat', async (req, res) => {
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

    const result = await pool.query<ChatMessageRow>(
      `SELECT * FROM (
         SELECT c.id, c.match_id, c.user_id, u.name AS user_name, c.text, c.created_at
         FROM chat_messages c
         JOIN users u ON u.id = c.user_id
         WHERE c.match_id = $1
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT 50
       ) sub
       ORDER BY created_at ASC, id ASC`,
      [matchId],
    );

    res.status(200).json({ messages: result.rows });
  } catch (err) {
    console.error('Fetch chat error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

chatRouter.post(
  '/:id/chat',
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    const matchId = String(req.params.id);
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';

    if (!text || text.length > 500) {
      res
        .status(400)
        .json({ error: 'text must be a non-empty string up to 500 characters' });
      return;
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

      if (!chatRateLimiter.allow(req.user!.id)) {
        res.status(429).json({
          error: 'Rate limit exceeded: max 5 messages per 10 seconds',
        });
        return;
      }

      const modResult = await moderateMessage(text);
      if (!modResult.allowed) {
        res.status(422).json({
          error: 'Message rejected by moderation',
        });
        return;
      }

      const insertRes = await pool.query<{
        id: string;
        match_id: string;
        user_id: string;
        text: string;
        created_at: string;
      }>(
        `INSERT INTO chat_messages (match_id, user_id, text)
         VALUES ($1, $2, $3)
         RETURNING id, match_id, user_id, text, created_at`,
        [matchId, req.user!.id, text],
      );

      const userRes = await pool.query<{ name: string }>(
        'SELECT name FROM users WHERE id = $1',
        [req.user!.id],
      );

      const message: ChatMessageRow = {
        ...insertRes.rows[0],
        user_name: userRes.rows[0]?.name ?? 'Fan',
      };

      await broadcastMatchEvent(matchId, {
        type: 'chat',
        message,
      });

      res.status(201).json({ message });
    } catch (err) {
      console.error('Post chat error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  },
);
