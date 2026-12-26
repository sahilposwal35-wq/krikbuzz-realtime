import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { createClient, type RedisClientType } from 'redis';
import { pool } from '../db.js';
import type { BallRecord } from '../engine/cricket.js';

const MAX_BUFFERED_BYTES = 1024 * 1024;
const HEARTBEAT_INTERVAL_MS = 30_000;
const REPLAY_PAGE_SIZE = 500;
const REDIS_CHANNEL = 'krikbuzz:matches';

export interface BroadcastEvent {
  type: string;
  seq?: number;
  [key: string]: unknown;
}

interface BufferedMessage {
  payload: string;
  seq?: number;
}

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  state: 'REPLAYING' | 'LIVE';
  pendingBuffer: BufferedMessage[];
  lastSentSeq: number;
  isAlive: boolean;
}

const rooms = new Map<string, Set<ClientMeta>>();
let wss: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;
let redisPub: RedisClientType | null = null;
let redisSub: RedisClientType | null = null;

function addClientToRoom(client: ClientMeta): void {
  let room = rooms.get(client.matchId);
  if (!room) {
    room = new Set();
    rooms.set(client.matchId, room);
  }
  room.add(client);
}

function removeClientFromRoom(client: ClientMeta): void {
  const room = rooms.get(client.matchId);
  if (!room) return;
  room.delete(client);
  if (room.size === 0) {
    rooms.delete(client.matchId);
  }
}

function sendSafe(client: ClientMeta, payload: string): boolean {
  if (client.ws.readyState !== WebSocket.OPEN) {
    return false;
  }
  if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
    client.ws.terminate();
    removeClientFromRoom(client);
    return false;
  }
  client.ws.send(payload);
  return true;
}

function deliverToLocalRoom(matchId: string, event: BroadcastEvent): void {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) return;

  const payload = JSON.stringify(event);
  // Only balls are deduped by seq; commentary reuses the ball's seq
  const seq = event.type === 'ball' && typeof event.seq === 'number' ? event.seq : undefined;

  for (const client of room) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      removeClientFromRoom(client);
      continue;
    }
    if (client.state === 'REPLAYING') {
      client.pendingBuffer.push({ payload, seq });
    } else {
      sendSafe(client, payload);
    }
  }
}

export async function broadcastMatchEvent(
  matchId: string,
  event: BroadcastEvent,
): Promise<void> {
  if (redisPub && redisPub.isOpen) {
    await redisPub.publish(
      REDIS_CHANNEL,
      JSON.stringify({ matchId, event }),
    );
    return;
  }
  deliverToLocalRoom(matchId, event);
}

async function replayMissedBalls(
  client: ClientMeta,
  since: number,
): Promise<void> {
  try {
    let cursor = since;

    while (client.ws.readyState === WebSocket.OPEN) {
      const page = await pool.query<BallRecord>(
        `SELECT * FROM balls
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC
         LIMIT $3`,
        [client.matchId, cursor, REPLAY_PAGE_SIZE],
      );

      if (page.rows.length === 0) {
        break;
      }

      for (const ball of page.rows) {
        const payload = JSON.stringify({ type: 'ball', ...ball });
        if (!sendSafe(client, payload)) {
          return;
        }
        client.lastSentSeq = ball.seq;
        cursor = ball.seq;
      }

      if (page.rows.length < REPLAY_PAGE_SIZE) {
        break;
      }
    }

    while (client.pendingBuffer.length > 0) {
      const item = client.pendingBuffer.shift()!;
      if (item.seq !== undefined && item.seq <= client.lastSentSeq) {
        continue;
      }
      if (!sendSafe(client, item.payload)) {
        return;
      }
      if (item.seq !== undefined) {
        client.lastSentSeq = item.seq;
      }
    }

    client.state = 'LIVE';
  } catch (err) {
    console.error('WebSocket replay error:', err);
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.close(1011, 'Replay failed');
    }
    removeClientFromRoom(client);
  }
}

async function initRedisIfConfigured(): Promise<void> {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return;

  redisPub = createClient({ url: redisUrl });
  redisSub = redisPub.duplicate();

  redisPub.on('error', (err) => {
    console.error('Redis pub error:', err.message);
  });
  redisSub.on('error', (err) => {
    console.error('Redis sub error:', err.message);
  });

  await redisPub.connect();
  await redisSub.connect();
  await redisSub.subscribe(REDIS_CHANNEL, (raw) => {
    try {
      const parsed = JSON.parse(raw) as {
        matchId: string;
        event: BroadcastEvent;
      };
      deliverToLocalRoom(parsed.matchId, parsed.event);
    } catch (err) {
      console.error('Redis message parse error:', err);
    }
  });

  console.log('WebSocket hub connected to Redis Pub/Sub.');
}

export async function attachWebSocketHub(server: http.Server): Promise<void> {
  await initRedisIfConfigured();

  wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    wss!.handleUpgrade(req, socket, head, (ws) => {
      void handleConnection(ws, url);
    });
  });

  heartbeatTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive || client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
          client.ws.terminate();
          removeClientFromRoom(client);
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
}

async function handleConnection(ws: WebSocket, url: URL): Promise<void> {
  const matchId = url.searchParams.get('matchId')?.trim() ?? '';
  const rawSince = url.searchParams.get('since');

  if (!matchId) {
    ws.close(1008, 'matchId is required');
    return;
  }

  let since: number | null = null;
  if (rawSince !== null) {
    const parsed = Number(rawSince);
    if (!Number.isInteger(parsed) || parsed < 0) {
      ws.close(1008, 'since must be a non-negative integer');
      return;
    }
    since = parsed;
  }

  try {
    const matchRes = await pool.query<{ id: string }>(
      'SELECT id FROM matches WHERE id = $1',
      [matchId],
    );
    if (matchRes.rows.length === 0) {
      ws.close(1008, 'Match not found');
      return;
    }
  } catch (err) {
    console.error('WS match lookup failed:', err);
    ws.close(1011, 'Internal error');
    return;
  }

  const client: ClientMeta = {
    ws,
    matchId,
    state: since !== null ? 'REPLAYING' : 'LIVE',
    pendingBuffer: [],
    lastSentSeq: since ?? 0,
    isAlive: true,
  };

  addClientToRoom(client);

  ws.on('pong', () => {
    client.isAlive = true;
  });

  ws.on('close', () => {
    removeClientFromRoom(client);
  });

  ws.on('error', () => {
    removeClientFromRoom(client);
  });

  if (since !== null) {
    await replayMissedBalls(client, since);
  }
}

export async function closeWebSocketHub(): Promise<void> {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wss) {
    for (const room of rooms.values()) {
      for (const client of room) {
        client.ws.terminate();
      }
    }
    rooms.clear();
    wss.close();
    wss = null;
  }
  if (redisSub?.isOpen) await redisSub.quit();
  if (redisPub?.isOpen) await redisPub.quit();
}
