# AI Development Log

| Step | What AI Wrote | Developer Checked / Rejected | Issues & Fixes |
|---|---|---|---|
| Step 1 | Monorepo scaffold (`/server` Express+TS, `/client` React+Vite+Tailwind, Docker Postgres) | Verified `/api/health` and Vite boot | None |
| Step 2 | Idempotent SQL migration runner and initial schema (`001_initial_schema.sql`) | Verified double-run idempotency and unique constraints | None |
| Step 3 | JWT auth (`signup`, `login`, `me`, `admin-check`), `bcrypt` cost 10, admin seeding | Verified 401/403/200 RBAC and spoofed-role rejection | Fixed `dotenv` path resolution in `server/src/db.ts` when running from repo root |
| Step 4 | `002_cycle_and_scoring_fields.sql`, pure cricket scoring engine + unit tests, advisory-locked simulator, `/api/matches*` routes | Verified 5 unit tests and API/simulator checks | Fixed Express 5 `req.params.id` typing (`String(req.params.id)`) and `cp -r` nesting `dist/migrations/migrations` by cleaning `dist/migrations` before copy |
| Step 5 | Native `ws` hub (`/ws?matchId&since`), `REPLAYING -> LIVE` buffer/dedup, 30s heartbeat, slow-client drop, optional Redis Pub/Sub, 50-client WS load/reconnect verifier | Verified 50-client fan-out (424ms) & 0-gap/0-dup reconnect | None |
| Step 6 | Over-bucket predictions (`0-5`, `6-10`, `11+`), next-unstarted-over lock, transactional over/innings scoring (+10/+3/0), leaderboard endpoint & WS broadcast | Verified 2 unit tests, 409 lock/duplicate, and over-end scoring | None |
| Step 7 | Chat routes (`GET/POST /api/matches/:id/chat`), 5/10s sliding-window limiter (`429`), English+Hinglish filter + Gemini/Groq moderation (`422`), WS chat broadcast | Verified 2 unit tests, 422 moderation, and 429 rate limit | None |
| Step 8 | Non-blocking ball commentary + hash cache + number check, grounded Ask (`POST /api/matches/:id/ask`), 3-highlight `innings_summaries` | Verified 12 unit tests, commentary persistence, Ask grounding/refusal, and innings summary | Added `old` to out-of-scope regex in `ask.ts` after `ai.test.ts` caught `"How old is Virat Kohli?"` returning `null` |
| Step 9 | Mobile-first live scoreboard, ball-by-ball commentary feed, `useMatchSocket` reconnect hook (`since=lastSeq` + exponential backoff), accessible `AuthModal` | Verified TS/Vite build & dev proxy | None |
| Step 10 | `PredictionsPanel`, `ChatPanel` (`429`/`422` feedback), `AskPanel` + innings highlights, responsive mobile tabs + desktop 2-col layout | Verified build & proxied endpoints | None |
| Step 11 | PWA `manifest.json` + `/sw.js` offline cache + `localStorage` scorecard snapshot, Web Speech API mic button in `AskPanel` | Verified build & PWA assets | Added `client/src/vite-env.d.ts` for `import.meta.env.PROD` |
| Step 12 | Single-origin static serving, `render.yaml`, automated `contract.test.ts`, root `npm test`, and `README.md` | Verified `npm run build`, single-origin `/`, 12 unit tests, 6 contract tests, and 50-client WS load test | Separated `422` user from `429` user in `contract.test.ts` since rate limiter runs before moderation; added `--include=dev` in `render.yaml`, `*.tsbuildinfo` to `.gitignore`, and wicket `Notification` toggle |
