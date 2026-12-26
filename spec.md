# Krikbuzz Live: spec

This file is the single source of truth for rules, architecture and contracts. `workflow.md` holds the step order and commit messages. If they conflict, stop and ask.

Deadline: 26 Dec, 11:59 PM (repo, live link, 3 lines). The link stays up until 31 Jan.

## Kickoff prompt

> Read `spec.md` and `workflow.md`. Act as a senior engineer pairing with me. I must understand and defend every line.
>
> Work on one step only, starting at Step 1. For each step:
> 1. Before coding, explain the goal, your approach, one alternative you rejected, and the files you will touch. Wait for my "go".
> 2. Write only this step, in plain idiomatic TypeScript. Do not prepare later steps.
> 3. Run the checks and show the real output. Fix failures.
> 4. Walk me through the diff. Ask me one question about it to test my understanding.
> 5. Propose a commit message: the subject from `workflow.md`, then a short body in plain words saying why, any trade-off, and what was tested. State only what really happened.
> 6. Stop. I review the diff, change what I want, and commit it myself. Continue only when I say "Proceed".
>
> Never commit for me. Never batch steps, backdate, rewrite history, or invent bugs, fixes or test results. If something breaks, fix it openly and add a line to `AI_LOG.md`.

## 1. Engineering rules

- Build only the current step. No TODOs, placeholders, dead code or unneeded dependencies.
- Write plain, idiomatic TypeScript. Comment only non-obvious decisions.
- Report checks as PASS, FAIL, BLOCKED or NOT RUN, with real output. Do not commit a failing step.
- The developer makes each commit after reviewing it. Never amend, squash, backdate or fabricate commits.
- After each step, report: what changed, why, how it works, trade-offs, test results, files, proposed commit message.
- Record in `AI_LOG.md` what AI wrote, what the developer checked or rejected, and what broke.
- Never commit secrets.

## 2. Stack

| Layer | Choice |
|---|---|
| Backend | Node, TypeScript, Express, native `ws` |
| Database | PostgreSQL, `pg`, parameterized SQL |
| Frontend | React, Vite, TypeScript, Tailwind |
| Hosting | One Render web service plus Render Postgres, same region, paid instances. One origin serves `/api`, `/ws` and the built client |
| LLM | Gemini primary, Groq fallback, template last. Model names come from env variables |

Suggested models: `gemini-3.5-flash-lite`, then Groq `openai/gpt-oss-20b`. Check both quotas in your own console before relying on them.

## 3. Data model

Migrations are idempotent.

- `users`: id (UUID), email (unique, lowercased), password_hash, name, role (`fan`/`admin`), created_at
- `matches`: id (text), team_a, team_b, status, cycle, current_innings, current_over, last_seq, overs_limit, created_at
- `balls`: id, match_id, seq, cycle, innings, over_number, ball_in_over, is_legal, batter, non_striker, bowler, runs_batter, runs_extras, extra_type, is_wicket, wicket_type, player_out, commentary, created_at. Unique `(match_id, seq)`
- `predictions`: id, match_id, user_id, cycle, innings, over_number, bucket, points_awarded, created_at. Unique `(match_id, user_id, cycle, innings, over_number)`
- `chat_messages`: id, match_id, user_id, text, created_at
- `commentary_cache`: ball_hash (PK), text
- `innings_summaries`: match_id, cycle, innings, highlights (JSONB). Unique `(match_id, cycle, innings)`

`cycle` increases each time the demo match restarts. `seq` never resets. `over_number` starts at 1.

## 4. Contract

| Endpoint | Auth | Input | Result |
|---|---|---|---|
| `GET /api/health` | Public | | `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | email, password, name | 201 `{ token, user }`, 409 if email exists |
| `POST /api/auth/login` | Public | email, password | 200 `{ token, user }`, 401 |
| `GET /api/matches` | Public | | `{ matches }` |
| `GET /api/matches/:id/balls` | Public | `?since=seq` | `{ balls }`, every ball after `seq` |
| `WS /ws` | Public | `?matchId&since` | `{ "type": "ball", "seq", ... }` |
| `POST /api/matches/:id/predictions` | Bearer | innings, over, bucket | 201, 409 duplicate or locked |
| `GET /api/matches/:id/leaderboard` | Public | | `{ leaderboard }` |
| `POST /api/matches/:id/chat` | Bearer | text | 201, 429, 422 |
| `POST /api/matches/:id/ask` | Public | question | `{ answer }` |
| `POST /api/matches/:id/simulate` | Admin | `{ balls?: number }`, default 1 | 200, 401, 403 |

Unknown match returns 404. Invalid input returns 400.

## 5. Behaviour

**Auth.** bcrypt cost 10. JWT HS256 with `{ sub, role }` and an expiry. Signup always creates a fan. The admin is seeded from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

**Scoring.** Wides and no-balls add runs and a `seq`, but no legal ball. Byes and leg byes are legal and not charged to the bowler. Run-outs are not bowler wickets. Handle strike rotation, free hits, all out and a chase won mid-over. Overs are `floor(legal/6).(legal%6)`. Run rate is 0 when there are no legal balls.

**Simulator.** Demo match delivers at least one ball every 3 s and loops forever from a fixed seeded script. One transaction locks the match row, increments `last_seq`, inserts the ball and updates match state. Broadcast only after commit. Manual `simulate` uses the same function. Only the holder of a Postgres advisory lock runs the timer.

**Replay.** Register the socket as REPLAYING and buffer live messages. Read `seq > since` in pages of 500, in order. Send them, then flush the buffer, skipping any `seq` already sent. Mark the socket LIVE. Without `since`, send live balls only. Use a heartbeat and drop clients that cannot keep up. The REST endpoint also reads in pages but returns every ball.

**Predictions.** Only the next unstarted over is open. It locks when its first delivery is stored. The insert locks the match row, so it cannot race the simulator. Over runs include extras. Exact bucket scores 10, an adjacent bucket 3, otherwise 0. Score in one transaction when the over or innings ends. The leaderboard totals all cycles.

**Chat.** Check the sliding window of 5 messages per 10 s first (429). Then run a local English and Hinglish filter, then LLM moderation (422). If the LLM is unavailable, rely on the local filter.

**Commentary.** Never delays a ball. Generate one batch per over in the background, one line per ball, from ball data only. Cache by hash of that data. Reject any line with a number absent from the input. Use a template on failure. Send as `{ "type": "commentary", "seq", "commentary" }`.

**Ask.** Rules, then the LLM if needed, map the question to a fixed list of intents. The server runs SQL for the current cycle and fills a template. The LLM never writes numbers. Unsupported questions are refused.

**UI.** Mobile first, with loading, empty and error states, keyboard use and screen reader announcements. Reconnect with backoff and the last `seq`.

## 6. Walkthrough questions

Answer these from the code you built, after you build it.

1. How does a reconnecting fan get missed balls without gaps or duplicates?
2. How do you stop the AI inventing stats?
3. What breaks first at 100,000 fans? Start from one Node process doing all fan-out, then reconnect storms on Postgres, then LLM quotas.
4. Which bug took longest, and how did you find it?
5. Where did you reject AI output?
