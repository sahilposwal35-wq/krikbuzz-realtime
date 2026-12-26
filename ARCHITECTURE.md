# Krikbuzz Live — Architecture

## System Diagram

```mermaid
flowchart LR
  C["React PWA (/client)"] -->|"REST /api and WS /ws"| S["Express 4 + ws (/server)"]
  S -->|"3s Simulator + ACID Tx"| DB[("PostgreSQL")]
  S -.->|"Optional REDIS_URL"| R[("Redis Pub/Sub")]
  S -->|"Async Commentary"| AI["Gemini / Groq / Template"]
  S -->|"SQL Factsheet + Intent"| DB
```

```text
React PWA (/client)
   |-- REST /api/* & WS /ws?matchId&since --> Express 4 + ws (/server)
                                                |-- 3s Simulator + ACID Tx --> PostgreSQL (pg)
                                                |-- Optional REDIS_URL ------> Redis Pub/Sub
                                                |-- Async Fire-and-Forget ---> Gemini -> Groq -> Template
```

## Core Data Flow

1. **Live Ball Path (< 1s):** The advisory-locked simulator (`pg_try_advisory_lock`) runs `deliverBalls('demo', 1)` every 3s inside a Postgres transaction (`SELECT ... FOR UPDATE` on `matches`), increments `last_seq`, inserts into `balls`, settles any completed over's predictions, and commits. Only after `COMMIT` does the WS hub fan out `{ type: "ball", seq, ... }` to the match room.
2. **Zero-Gap Reconnect Replay:** Reconnecting clients pass `?since=<lastSeq>`. The WS hub registers the socket in `REPLAYING` mode with a per-socket buffer, streams missed balls from Postgres in 500-row pages, drains buffered live frames skipping already-sent `ball` `seq`s, and switches to `LIVE`.
3. **Non-Blocking AI & Grounded Ask:** Ball commentary runs fire-and-forget after `COMMIT`, caches only validated LLM text in `commentary_cache`, and rejects any line with numbers absent from the delivery. `POST /api/matches/:id/ask` maps questions to fixed intents, computes exact numbers in SQL for the current `cycle`, and refuses unsupported queries.

## Data Model

- `users`: `id (UUID PK)`, `email (UNIQUE)`, `password_hash`, `name`, `role ('fan' | 'admin')`, `created_at`
- `matches`: `id (TEXT PK)`, `team_a`, `team_b`, `status`, `cycle`, `current_innings`, `current_over`, `last_seq`, `overs_limit`, `created_at`
- `balls`: `id`, `match_id (FK)`, `seq`, `cycle`, `innings`, `over_number`, `ball_in_over`, `is_legal`, `batter`, `non_striker`, `bowler`, `runs_batter`, `runs_extras`, `extra_type`, `is_wicket`, `wicket_type`, `player_out`, `commentary`, `created_at` — `UNIQUE (match_id, seq)`
- `predictions`: `id`, `match_id (FK)`, `user_id (FK)`, `cycle`, `innings`, `over_number`, `bucket ('0-5'|'6-10'|'11+')`, `points_awarded`, `created_at` — `UNIQUE (match_id, user_id, cycle, innings, over_number)`
- `chat_messages`: `id`, `match_id (FK)`, `user_id (FK)`, `text`, `created_at`
- `commentary_cache`: `ball_hash (PK)`, `text`, `created_at`
- `innings_summaries`: `id`, `match_id (FK)`, `cycle`, `innings`, `highlights (JSONB)`, `created_at` — `UNIQUE (match_id, cycle, innings)`

## Key Trade-Offs

- **Single-Origin Serving:** Express serves `/api/*`, `/ws`, and `client/dist` from one Render web service to avoid CORS and cross-origin WebSocket proxy issues.
- **Postgres Replay vs. Ring Buffer:** `/ws` reconnects page directly from `balls` (`500` rows/page). Simple and durable now; at 100k concurrent reconnects we would add an in-memory/Redis ring buffer to prevent DB read storms.
- **Intent-Mapped SQL Ask vs. Free-Form LLM:** Restricting `Ask` to fixed intents + SQL queries prevents numeric hallucinations at the cost of refusing unsupported stat queries.
- **In-Memory Rate Limiters:** Sliding-window limits (`chat`, `ask`, `login`, `signup`) avoid DB round-trips per request, trading multi-instance shared state for O(1) speed on a single web service.
