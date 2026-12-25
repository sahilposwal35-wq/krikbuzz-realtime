import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthModal } from './components/AuthModal.tsx';
import { BallFeed } from './components/BallFeed.tsx';
import { ScoreboardCard } from './components/ScoreboardCard.tsx';
import { useMatchSocket } from './hooks/useMatchSocket.ts';
import type {
  BallRecord,
  MatchApiItem,
  MatchScoreboard,
  User,
} from './types.ts';
import { deriveScoreboardFromBalls } from './utils/cricket.ts';

const MATCH_ID = 'demo';

const EMPTY_SCOREBOARD: MatchScoreboard = {
  matchId: MATCH_ID,
  teamA: 'India',
  teamB: 'Australia',
  status: 'live',
  cycle: 1,
  currentInnings: 1,
  currentOver: 1,
  lastSeq: 0,
  oversLimit: 5,
  target: null,
  innings: [
    {
      innings: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
      extras: 0,
      isAllOut: false,
      isComplete: false,
    },
  ],
  striker: 'R. Sharma',
  nonStriker: 'S. Gill',
  bowler: 'M. Starc',
  freeHit: false,
};

function readStoredUser(): { token: string | null; user: User | null } {
  try {
    const token = localStorage.getItem('krikbuzz_token');
    const rawUser = localStorage.getItem('krikbuzz_user');
    if (!token || !rawUser) return { token: null, user: null };
    return { token, user: JSON.parse(rawUser) as User };
  } catch {
    return { token: null, user: null };
  }
}

export default function App() {
  const initialAuth = useMemo(() => readStoredUser(), []);
  const [token, setToken] = useState<string | null>(initialAuth.token);
  const [user, setUser] = useState<User | null>(initialAuth.user);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [baseScoreboard, setBaseScoreboard] =
    useState<MatchScoreboard>(EMPTY_SCOREBOARD);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);

  const loadInitialMatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [matchRes, ballsRes] = await Promise.all([
        fetch('/api/matches'),
        fetch(`/api/matches/${MATCH_ID}/balls?since=0`),
      ]);
      if (!matchRes.ok || !ballsRes.ok) {
        throw new Error('Failed to load match data');
      }

      const matchJson = (await matchRes.json()) as { matches: MatchApiItem[] };
      const demoMatch = matchJson.matches.find((m) => m.id === MATCH_ID);
      if (demoMatch?.scoreboard) {
        setBaseScoreboard(demoMatch.scoreboard);
      }

      const ballsJson = (await ballsRes.json()) as { balls: BallRecord[] };
      setBalls(ballsJson.balls);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach match server',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialMatch();
  }, [loadInitialMatch]);

  const handleBall = useCallback((incoming: BallRecord) => {
    setBalls((prev) => {
      if (prev.some((b) => b.seq === incoming.seq)) return prev;
      return [...prev, incoming];
    });
  }, []);

  const handleCommentary = useCallback((seq: number, commentary: string) => {
    setBalls((prev) =>
      prev.map((b) => (b.seq === seq ? { ...b, commentary } : b)),
    );
  }, []);

  const lastSeq = useMemo(
    () =>
      balls.reduce(
        (max, b) => Math.max(max, b.seq),
        baseScoreboard.lastSeq,
      ),
    [balls, baseScoreboard.lastSeq],
  );

  const wsStatus = useMatchSocket({
    matchId: MATCH_ID,
    lastSeq,
    enabled: !loading,
    onBall: handleBall,
    onCommentary: handleCommentary,
  });

  const scoreboard = useMemo(
    () => deriveScoreboardFromBalls(baseScoreboard, balls),
    [baseScoreboard, balls],
  );

  const handleAuthSuccess = (newToken: string, newUser: User) => {
    localStorage.setItem('krikbuzz_token', newToken);
    localStorage.setItem('krikbuzz_user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  };

  const handleSignOut = () => {
    localStorage.removeItem('krikbuzz_token');
    localStorage.removeItem('krikbuzz_user');
    setToken(null);
    setUser(null);
  };

  const handleSimulateBall = async () => {
    if (!token) return;
    setSimulating(true);
    try {
      await fetch(`/api/matches/${MATCH_ID}/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ balls: 1 }),
      });
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-sm font-black text-slate-950">
              KB
            </span>
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white">
              Krikbuzz Live
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={handleSimulateBall}
                disabled={simulating}
                className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
              >
                {simulating ? 'Ticking...' : '+1 Ball'}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-slate-300">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-4 py-4 sm:py-6">
        <ScoreboardCard scoreboard={scoreboard} wsStatus={wsStatus} />
        <BallFeed
          balls={balls}
          cycle={scoreboard.cycle}
          loading={loading}
          error={error}
          onRetry={loadInitialMatch}
        />
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
