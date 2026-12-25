# Krikbuzz Live

Real-time cricket match centre with native WebSockets, over-bucket predictions, moderated fan chat, non-blocking AI commentary, and SQL-grounded Q&A.

## Architecture

- **Backend (`/server`):** Node.js, TypeScript, Express, native `ws`, PostgreSQL (`pg` parameterized SQL).
- **Frontend (`/client`):** React, Vite, TypeScript, Tailwind CSS, offline PWA (`manifest.json` + `/sw.js`), Web Speech API voice input.
- **Single-Origin Serving:** In production, Express serves `/api/*`, `/ws`, and the built `client/dist` static bundle from one origin.
- **AI Stack:** Gemini primary + Groq fallback (via env vars) with deterministic local fallbacks.

## Local Setup

1. Start PostgreSQL:
   ```bash
   docker compose up -d
   ```
2. Configure `server/.env` (copy from `server/.env.example`):
   ```bash
   cp server/.env.example server/.env
   ```
3. Install dependencies, build, and run:
   ```bash
   npm --prefix server install && npm --prefix client install
   npm run build
   npm start
   ```
   Open `http://localhost:3000`.

## Running Tests

With the server running (or set `TEST_BASE_URL` / `TEST_HTTP_URL` / `TEST_WS_URL` for a deployed URL):

```bash
npm test
```

Individual suites:
- `npm run test:unit` — Pure cricket math, prediction scoring, chat moderation/rate-limit, and AI guardrails.
- `npm run test:contract` — Full REST API contract suite.
- `npm run test:ws` — 50-client concurrent WebSocket fan-out and gapless reconnect replay test.

## API & WebSocket Contract

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /api/health` | Public | `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` -> `201 { token, user }` (always `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` -> `200 { token, user }` |
| `GET /api/matches` | Public | `{ matches }` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls }` paged in chunks of 500 |
| `WS /ws?matchId=<id>&since=<seq>` | Public | `REPLAYING -> LIVE` buffer & deduplication |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` -> `201` or `409` |
| `GET /api/matches/:id/leaderboard` | Public | `{ leaderboard }` across all cycles |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` -> `201`, `429` (5/10s), `422` (moderated) |
| `POST /api/matches/:id/ask` | Public | `{ question }` -> `{ answer }` (SQL-grounded + refusal) |
| `POST /api/matches/:id/simulate` | Admin | `{ balls? }` -> `200`, `401`, `403` |
