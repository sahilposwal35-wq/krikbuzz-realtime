import express from 'express';
import cors from 'cors';
import { pool } from './db.js';
import { authRouter } from './routes/auth.js';
import { seedAdmin } from './seedAdmin.js';

export const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.use('/api/auth', authRouter);

const port = Number(process.env.PORT) || 3000;

if (process.env.NODE_ENV !== 'test') {
  seedAdmin()
    .then(() => {
      app.listen(port, () => {
        console.log(`Krikbuzz Live server listening on port ${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to seed admin on startup:', err);
      process.exit(1);
    });
}

export { pool };
