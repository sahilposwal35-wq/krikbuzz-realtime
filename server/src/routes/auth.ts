import { Router } from 'express';
import bcrypt from 'bcrypt';
import { pool } from '../db.js';
import {
  requireAdmin,
  requireAuth,
  signToken,
  type AuthenticatedRequest,
  type UserRole,
} from '../middleware/auth.js';
import { rateLimitByIp } from '../middleware/rateLimit.js';

const BCRYPT_COST = 10;

export const authRouter = Router();
const signupLimiter = rateLimitByIp(20, 60_000, 'signup');
const loginLimiter = rateLimitByIp(30, 60_000, 'login');

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  password_hash?: string;
}

authRouter.post('/signup', signupLimiter, async (req, res) => {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

  if (!rawEmail || !rawEmail.includes('@')) {
    res.status(400).json({ error: 'Valid email is required' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  if (!name) {
    res.status(400).json({ error: 'Name is required' });
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const result = await pool.query<UserRow>(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, 'fan')
       RETURNING id, email, name, role`,
      [rawEmail, passwordHash, name],
    );

    const user = result.rows[0];
    const token = signToken({ id: user.id, role: user.role });
    res.status(201).json({ token, user });
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr.code === '23505') {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!rawEmail || !password) {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }

  try {
    const result = await pool.query<UserRow>(
      `SELECT id, email, name, role, password_hash
       FROM users
       WHERE email = $1`,
      [rawEmail],
    );

    const row = result.rows[0];
    if (!row || !row.password_hash) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
    };
    const token = signToken({ id: user.id, role: user.role });
    res.status(200).json({ token, user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const result = await pool.query<UserRow>(
      'SELECT id, email, name, role FROM users WHERE id = $1',
      [req.user!.id],
    );
    const user = result.rows[0];
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.status(200).json({ user });
  } catch (err) {
    console.error('Me endpoint error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

authRouter.get(
  '/admin-check',
  requireAuth,
  requireAdmin,
  (_req: AuthenticatedRequest, res) => {
    res.status(200).json({ status: 'ok', role: 'admin' });
  },
);
