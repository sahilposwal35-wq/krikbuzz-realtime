import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { pool } from './db.js';
import { getJwtSecret } from './middleware/auth.js';
import { runMigrations } from './migrate.js';
import { aiRouter } from './routes/ai.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { matchesRouter } from './routes/matches.js';
import { predictionsRouter } from './routes/predictions.js';
import { seedAdmin } from './seedAdmin.js';
import { startDemoSimulator } from './services/simulator.js';
import { attachWebSocketHub } from './ws/hub.js';

export const app = express();

// Respect X-Forwarded-For behind Render's reverse proxy for per-IP rate limiting
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid JSON payload' });
    return;
  }
  next(err);
});

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/matches', predictionsRouter);
app.use('/api/matches', chatRouter);
app.use('/api/matches', aiRouter);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistDir = path.resolve(__dirname, '../../client/dist');

if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.use((req, res, next) => {
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/api/') ||
      req.path === '/ws'
    ) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

const port = Number(process.env.PORT) || 3000;

if (process.env.NODE_ENV !== 'test') {
  getJwtSecret();
  const server = http.createServer(app);

  runMigrations()
    .then(() => seedAdmin())
    .then(() => attachWebSocketHub(server))
    .then(() => startDemoSimulator(3000))
    .then(() => {
      // Retry so a new instance takes over after a redeploy releases the lock
      setInterval(() => {
        startDemoSimulator(3000).catch((err) => console.error('Simulator retry:', err));
      }, 5000);
      server.listen(port, () => {
        console.log(`Krikbuzz Live server listening on port ${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to initialize server:', err);
      process.exit(1);
    });
}

export { pool };
