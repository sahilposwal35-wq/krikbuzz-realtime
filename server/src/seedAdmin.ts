import bcrypt from 'bcrypt';
import { pool } from './db.js';

const BCRYPT_COST = 10;

export async function seedAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    return;
  }

  const existing = await pool.query<{ id: string; role: string }>(
    'SELECT id, role FROM users WHERE email = $1',
    [email],
  );

  if (existing.rows.length === 0) {
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await pool.query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, 'Admin', 'admin')`,
      [email, passwordHash],
    );
    console.log(`Seeded admin account: ${email}`);
    return;
  }

  if (existing.rows[0].role !== 'admin') {
    await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [
      existing.rows[0].id,
    ]);
  }
}
