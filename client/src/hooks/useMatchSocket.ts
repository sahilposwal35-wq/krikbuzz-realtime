import { useEffect, useRef, useState } from 'react';
import type {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  WsConnectionStatus,
} from '../types.ts';

interface UseMatchSocketOptions {
  matchId: string;
  lastSeq: number;
  enabled: boolean;
  onBall: (ball: BallRecord) => void;
  onCommentary: (seq: number, commentary: string) => void;
  onLeaderboard?: (leaderboard: LeaderboardEntry[]) => void;
  onChat?: (message: ChatMessage) => void;
  onInningsSummary?: (summary: InningsSummary) => void;
}

export function useMatchSocket({
  matchId,
  lastSeq,
  enabled,
  onBall,
  onCommentary,
  onLeaderboard,
  onChat,
  onInningsSummary,
}: UseMatchSocketOptions): WsConnectionStatus {
  const [status, setStatus] = useState<WsConnectionStatus>('connecting');

  const lastSeqRef = useRef(lastSeq);
  lastSeqRef.current = Math.max(lastSeqRef.current, lastSeq);

  const callbacksRef = useRef({
    onBall,
    onCommentary,
    onLeaderboard,
    onChat,
    onInningsSummary,
  });
  callbacksRef.current = {
    onBall,
    onCommentary,
    onLeaderboard,
    onChat,
    onInningsSummary,
  };

  useEffect(() => {
    if (!enabled) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;

      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const sinceParam =
        lastSeqRef.current > 0 ? `&since=${lastSeqRef.current}` : '';
      const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}${sinceParam}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            seq?: number;
            commentary?: string;
            leaderboard?: LeaderboardEntry[];
            message?: ChatMessage;
            innings?: number;
            highlights?: string[];
          };

          if (msg.type === 'ball' && typeof msg.seq === 'number') {
            lastSeqRef.current = Math.max(lastSeqRef.current, msg.seq);
            callbacksRef.current.onBall(msg as unknown as BallRecord);
          } else if (
            msg.type === 'commentary' &&
            typeof msg.seq === 'number' &&
            typeof msg.commentary === 'string'
          ) {
            callbacksRef.current.onCommentary(msg.seq, msg.commentary);
          } else if (msg.type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
            callbacksRef.current.onLeaderboard?.(msg.leaderboard);
          } else if (msg.type === 'chat' && msg.message) {
            callbacksRef.current.onChat?.(msg.message);
          } else if (
            msg.type === 'innings_summary' &&
            typeof msg.innings === 'number' &&
            Array.isArray(msg.highlights)
          ) {
            callbacksRef.current.onInningsSummary?.({
              innings: msg.innings,
              highlights: msg.highlights,
            });
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        if (!navigator.onLine) {
          setStatus('offline');
          return;
        }
        setStatus('reconnecting');
        const delayMs = Math.min(15_000, 1000 * 2 ** attempt);
        attempt += 1;
        retryTimer = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      attempt = 0;
      connect();
    };

    const handleOffline = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      ws?.close();
      setStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [matchId, enabled]);

  return status;
}
