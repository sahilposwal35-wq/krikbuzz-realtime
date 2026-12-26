# Krikbuzz Live

**Live URL:** `https://<your-render-service>.onrender.com` *(deploy via `render.yaml` and replace with your live Render URL)*

## 3-Line Description

Krikbuzz Live is a mobile-first real-time cricket match centre powered by Node/Express, PostgreSQL, and native WebSockets (`REPLAYING -> LIVE` zero-gap reconnect replay).
It pairs an advisory-locked 3-second looping `demo` match simulator with transactional over-bucket predictions, rate-limited and AI-moderated fan chat, and non-blocking AI commentary.
"Ask the Match" and innings summaries compute all statistics deterministically in SQL and enforce strict numeric and scope guardrails so the LLM never invents numbers.

## Architecture

- **Backend (`/server`):** Node.js, TypeScript, Express 4, native `ws`, PostgreSQL (`pg` parameterized SQL).
- **Frontend (`/client`):** React, Vite, TypeScript, Tailwind CSS.
- **Single-Origin Serving:** In production, Express serves `/api/*`, `/ws`, and the built `client/dist` static bundle from one origin.
- **AI Stack:** Gemini primary (`gemini-3.5-flash-lite`) + Groq fallback (`openai/gpt-oss-20b`), 10-minute cooldown on quota errors, and deterministic local fallbacks.

## Local Setup & Environment

1. Start PostgreSQL:
   ```bash
   docker compose up -d
   ```
2. Configure `server/.env` from [server/.env.example](server/.env.example):
   ```bash
   cp server/.env.example server/.env
   ```
3. Install dependencies, build, and run:
   ```bash
   npm install --include=dev --prefix server && npm install --include=dev --prefix client
   npm run build
   npm start
   ```
   Open `http://localhost:3000`.

## Test Logins

- **Fan account:** Sign up via UI or `POST /api/auth/signup` (public signup always assigns `role: "fan"`).
- **Admin account (seeded on startup):** `admin@krikbuzz.live` with the password configured in `ADMIN_PASSWORD` (`admin-secret-password` in `server/.env.example` for local dev).

## Feature Status & AI Usage Log

- **M1 Auth & RBAC (`bcrypt` cost 10, HS256 JWT, `fan`/`admin`):** Implemented & verified.
- **M2 Live Feed & 3s Looping `demo` Simulator (advisory-locked):** Implemented & verified.
- **M3 Native `/ws` Hub & `REPLAYING -> LIVE` Replay:** Implemented & verified (50 clients < 1s, 0 gaps/duplicates).
- **M4 Predictions (`0-5`, `6-10`, `11+`), Locking & Leaderboard:** Implemented & verified (supports next-loop Over 1).
- **M5 Fan Chat (`429` 5/10s rate limit, `422` English/Hinglish + LLM moderation):** Implemented & verified.
- **M6 Non-Blocking AI Commentary & Grounded `Ask`:** Implemented & verified (hash cache, number guardrails, 10m quota cooldown).
- **M7 Mobile-First Night-Stadium UI & Accessibility:** Implemented & built cleanly.
- **G1 Redis Pub/Sub, G2 Innings Summary, Bonus (Offline PWA, Voice Ask, Wicket Alerts):** Implemented in code; G1/PWA/Voice/Alerts require live HTTPS/multi-instance verification.
- **AI Usage Log:** See [AI_LOG.md](AI_LOG.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## Running Tests

With the server running locally (or pass `TEST_BASE_URL`, `TEST_HTTP_URL`, and `TEST_WS_URL` for a deployed URL):

```bash
npm test
```

Verified locally:
- `npm run test:unit`: 16 unit tests (cricket math, prediction scoring, chat moderation/rate-limit, AI guardrails & cooldown).
- `npm run test:contract`: 7 REST API contract tests (auth/RBAC, matches/balls, predictions, chat 429/422, Ask player/refusal cases, malformed JSON 400).
- `npm run test:ws`: 50-client concurrent WebSocket fan-out (< 1s) and zero-gap reconnect replay test.

## Known Limits

- Per-IP and per-user sliding-window rate limiters are stored in Node memory (reset on restart; assumes a single web service instance).
- `REDIS_URL` Pub/Sub adapter, offline PWA service worker (`/sw.js`), Web Speech API voice input, and browser wicket `Notification` alerts are implemented in code and build cleanly, but require live HTTPS/multi-instance testing.

## API & WebSocket Contract

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /api/health` | Public | `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` -> `201 { token, user }` (always `fan`), `429` rate limit |
| `POST /api/auth/login` | Public | `{ email, password }` -> `200 { token, user }`, `429` rate limit |
| `GET /api/matches` | Public | `{ matches }` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Streamed `{ balls }` in 500-row pages |
| `WS /ws?matchId=<id>&since=<seq>` | Public | `REPLAYING -> LIVE` buffer & ball `seq` deduplication |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` -> `201` or `409` (supports next-loop Over 1) |
| `GET /api/matches/:id/leaderboard` | Public | `{ leaderboard }` across all cycles |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` -> `201`, `429` (5/10s), `422` (moderated) |
| `POST /api/matches/:id/ask` | Public | `{ question }` -> `{ answer }` (SQL-grounded + refusal), `429` rate limit |
| `POST /api/matches/:id/simulate` | Admin | `{ balls? }` -> `200`, `401`, `403` |

## Screenshots

### Live Scoreboard & Ball-by-Ball Feed
![Live Scoreboard and Ball-by-Ball Feed](screenshots/scoreboard-and-feed.png)

### Predictions & Fan Chat
![Predictions and Fan Chat](screenshots/predictions-and-chat.png)

### Ask the Match (Grounded Q&A)
![Ask the Match](screenshots/ask-the-match.png)

### Sign In / Sign Up Modal
![Auth Modal](screenshots/auth-modal.png)
