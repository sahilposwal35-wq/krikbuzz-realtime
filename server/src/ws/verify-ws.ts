import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const BASE_HTTP = process.env.TEST_HTTP_URL || 'http://localhost:3000';
const BASE_WS = process.env.TEST_WS_URL || 'ws://localhost:3000';

interface BallMsg {
  type: string;
  seq: number;
  created_at?: string;
}

async function loginAdmin(): Promise<string> {
  const res = await fetch(`${BASE_HTTP}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
      password: process.env.ADMIN_PASSWORD || 'admin-secret-password',
    }),
  });
  assert.equal(res.status, 200, 'Admin login should succeed');
  const data = (await res.json()) as { token: string };
  return data.token;
}

async function simulateBalls(token: string, balls: number): Promise<number[]> {
  const res = await fetch(`${BASE_HTTP}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ balls }),
  });
  assert.equal(res.status, 200, 'Simulate should succeed');
  const data = (await res.json()) as { balls: Array<{ seq: number }> };
  return data.balls.map((b) => b.seq);
}

function connectClient(url: string): Promise<{
  ws: WebSocket;
  received: number[];
  latenciesMs: number[];
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const received: number[] = [];
    const latenciesMs: number[] = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as BallMsg;
      if (msg.type === 'ball') {
        received.push(msg.seq);
        if (msg.created_at) {
          latenciesMs.push(Date.now() - new Date(msg.created_at).getTime());
        }
      }
    });

    ws.once('open', () => resolve({ ws, received, latenciesMs }));
    ws.once('error', reject);
  });
}

async function main(): Promise<void> {
  const token = await loginAdmin();

  // 1. Connect 50 concurrent live clients
  const clients = await Promise.all(
    Array.from({ length: 50 }, () =>
      connectClient(`${BASE_WS}/ws?matchId=demo`),
    ),
  );

  // 2. Trigger 3 balls and verify all 50 clients receive them in < 1000ms
  const t0 = Date.now();
  const seqsBatch1 = await simulateBalls(token, 3);
  const firstSeq = seqsBatch1[0];
  const lastSeqBatch1 = seqsBatch1[seqsBatch1.length - 1];

  await new Promise((r) => setTimeout(r, 400));
  const deliveryElapsed = Date.now() - t0;
  assert.ok(
    deliveryElapsed < 1000,
    `Expected < 1000ms delivery, got ${deliveryElapsed}ms`,
  );

  for (let i = 0; i < clients.length; i++) {
    for (const s of seqsBatch1) {
      assert.ok(
        clients[i].received.includes(s),
        `Client ${i} missed seq ${s}`,
      );
    }
  }

  // 3. Disconnect client 0 at firstSeq, simulate 4 more balls, then reconnect with since=firstSeq
  clients[0].ws.close();
  const seqsBatch2 = await simulateBalls(token, 4);
  const expectedReplay = [
    ...seqsBatch1.filter((s) => s > firstSeq),
    ...seqsBatch2,
  ];

  const reconnected = await connectClient(
    `${BASE_WS}/ws?matchId=demo&since=${firstSeq}`,
  );
  // Trigger 1 more ball during/right after reconnect
  const seqsBatch3 = await simulateBalls(token, 1);
  await new Promise((r) => setTimeout(r, 400));

  const fullExpected = [...expectedReplay, ...seqsBatch3];
  const uniqueReceived = new Set(reconnected.received);
  assert.equal(
    reconnected.received.length,
    uniqueReceived.size,
    'Reconnected client received duplicate seqs',
  );

  for (const s of fullExpected) {
    assert.ok(
      uniqueReceived.has(s),
      `Reconnected client missed seq ${s} (got ${reconnected.received.join(',')})`,
    );
  }

  for (let i = 1; i < reconnected.received.length; i++) {
    assert.ok(
      reconnected.received[i] > reconnected.received[i - 1],
      'Reconnected client received out-of-order seq',
    );
  }

  console.log(
    `PASS: 50 clients received batch in ${deliveryElapsed}ms; reconnected client replayed ${reconnected.received.length} balls (since=${firstSeq} -> ${lastSeqBatch1} -> ${seqsBatch3[0]}) with 0 gaps and 0 duplicates.`,
  );

  reconnected.ws.close();
  for (const c of clients) {
    c.ws.close();
  }
}

main().catch((err) => {
  console.error('WS verification failed:', err);
  process.exit(1);
});
