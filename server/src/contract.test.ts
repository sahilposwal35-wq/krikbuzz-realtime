import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function jsonReq(
  path: string,
  options: RequestInit = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe('Krikbuzz Live API contract', () => {
  const runId = Date.now();
  const fanEmail = `contract-fan-${runId}@test.com`;
  let fanToken = '';
  let adminToken = '';

  it('GET /api/health returns 200 ok', async () => {
    const res = await jsonReq('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });

  it('auth signup/login enforces fan role and RBAC on simulate', async () => {
    const signup = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: fanEmail,
        password: 'password123',
        name: 'Contract Fan',
        role: 'admin',
      }),
    });
    assert.equal(signup.status, 201);
    const user = signup.body.user as { role: string };
    assert.equal(user.role, 'fan');
    fanToken = signup.body.token as string;

    const dupSignup = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: fanEmail,
        password: 'password123',
        name: 'Contract Fan',
      }),
    });
    assert.equal(dupSignup.status, 409);

    const badLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: fanEmail, password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    const adminLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
        password: process.env.ADMIN_PASSWORD || 'admin-secret-password',
      }),
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.body.token as string;

    const unauthSim = await jsonReq('/api/matches/demo/simulate', {
      method: 'POST',
    });
    assert.equal(unauthSim.status, 401);

    const fanSim = await jsonReq('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanSim.status, 403);

    const adminSim = await jsonReq('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ balls: 1 }),
    });
    assert.equal(adminSim.status, 200);
  });

  it('matches & balls endpoints handle since, 404, and 400', async () => {
    const matches = await jsonReq('/api/matches');
    assert.equal(matches.status, 200);
    assert.ok(Array.isArray(matches.body.matches));

    const balls = await jsonReq('/api/matches/demo/balls?since=0');
    assert.equal(balls.status, 200);
    assert.ok(Array.isArray(balls.body.balls));

    const unknown = await jsonReq('/api/matches/does-not-exist/balls');
    assert.equal(unknown.status, 404);

    const badSince = await jsonReq('/api/matches/demo/balls?since=-5');
    assert.equal(badSince.status, 400);
  });

  it('predictions enforce next-over lock, 409 duplicate, and leaderboard', async () => {
    const matches = await jsonReq('/api/matches');
    const demo = (
      matches.body.matches as Array<{
        id: string;
        scoreboard: {
          currentInnings: number;
          oversLimit: number;
          innings: Array<{ innings: number; legalBalls: number }>;
        };
      }>
    ).find((m) => m.id === 'demo')!;

    const inn = demo.scoreboard.currentInnings;
    const balls = await jsonReq('/api/matches/demo/balls?since=0');
    const allBalls = balls.body.balls as Array<{
      cycle: number;
      innings: number;
      over_number: number;
    }>;
    const maxCycle = allBalls.reduce((m, b) => Math.max(m, b.cycle), 1);
    const maxOver = allBalls
      .filter((b) => b.cycle === maxCycle && b.innings === inn)
      .reduce((m, b) => Math.max(m, b.over_number), 0);

    const nextOver = maxOver + 1;
    const isNextLoop =
      (demo.scoreboard as { status?: string }).status === 'completed' ||
      (inn === 2 && nextOver > demo.scoreboard.oversLimit);
    const targetInn = isNextLoop ? 1 : inn;
    const targetOver = isNextLoop ? 1 : nextOver;

    if (targetOver <= demo.scoreboard.oversLimit) {
      const pred = await jsonReq('/api/matches/demo/predictions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ innings: targetInn, over: targetOver, bucket: '6-10' }),
      });
      assert.equal(pred.status, 201);

      const dup = await jsonReq('/api/matches/demo/predictions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ innings: targetInn, over: targetOver, bucket: '0-5' }),
      });
      assert.equal(dup.status, 409);
    }

    const lb = await jsonReq('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.ok(Array.isArray(lb.body.leaderboard));
  });

  it('chat enforces 422 moderation, 201 clean posts, and 429 rate limit', async () => {
    const abused = await jsonReq('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ text: 'kya chutiya bowling hai' }),
    });
    assert.equal(abused.status, 422);

    for (let i = 1; i <= 5; i++) {
      const ok = await jsonReq('/api/matches/demo/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ text: `Contract test cheer #${i}` }),
      });
      assert.equal(ok.status, 201);
    }

    const limited = await jsonReq('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: '6th message should 429' }),
    });
    assert.equal(limited.status, 429);
  });

  it('ask handles player stats, ambiguous surnames, and refuses unsupported queries', async () => {
    const score = await jsonReq('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    assert.equal(score.status, 200);
    assert.equal(typeof score.body.answer, 'string');

    const runs = await jsonReq('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'How many runs did Sharma score?' }),
    });
    assert.equal(runs.status, 200);
    assert.ok(String(runs.body.answer).includes('R. Sharma'));

    const wickets = await jsonReq('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'How many wickets did Starc take?' }),
    });
    assert.equal(wickets.status, 200);
    assert.ok(String(wickets.body.answer).includes('M. Starc'));

    const ambig = await jsonReq('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'How many runs did Yadav score?' }),
    });
    assert.equal(ambig.status, 200);
    assert.ok(String(ambig.body.answer).includes('S. Yadav or K. Yadav'));

    for (const q of [
      'What is the required run rate?',
      'What was the score in the earlier innings?',
      'How many sixes did Kohli hit?',
      'What is the weather in Melbourne?',
    ]) {
      const res = await jsonReq('/api/matches/demo/ask', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      assert.equal(res.status, 200);
      assert.ok(
        String(res.body.answer).includes('not available in the match data'),
        `Expected refusal for: ${q}`,
      );
    }
  });

  it('malformed JSON returns a JSON 400 error', async () => {
    const res = await fetch(`${BASE}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(res.status, 400);
    assert.ok((res.headers.get('content-type') || '').includes('application/json'));
    const body = (await res.json()) as { error?: string };
    assert.equal(typeof body.error, 'string');
  });
});
