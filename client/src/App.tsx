import { useCallback, useEffect, useMemo, useState } from 'react';
import { AskPanel } from './components/AskPanel.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { BallFeed } from './components/BallFeed.tsx';
import { ChatPanel } from './components/ChatPanel.tsx';
import { PredictionsPanel } from './components/PredictionsPanel.tsx';
import { ScoreboardCard } from './components/ScoreboardCard.tsx';
import { useMatchSocket } from './hooks/useMatchSocket.ts';
import type {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchApiItem,
  MatchScoreboard,
  User,
} from './types.ts';
import { deriveScoreboardFromBalls } from './utils/cricket.ts';

const MATCH_ID = 'demo';
const OFFLINE_SNAPSHOT_KEY = 'krikbuzz_offline_snapshot';

type MobileTab = 'feed' | 'predict' | 'chat' | 'ask';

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
  const [activeTab, setActiveTab] = useState<MobileTab>('feed');

  const [baseScoreboard, setBaseScoreboard] =
    useState<MatchScoreboard>(EMPTY_SCOREBOARD);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);

  const loadInitialMatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const matchRes = await fetch('/api/matches');
      if (!matchRes.ok) throw new Error('Failed to load match data');
      const matchJson = (await matchRes.json()) as { matches: MatchApiItem[] };
      const demoMatch = matchJson.matches.find((m) => m.id === MATCH_ID);
      // One cycle is far shorter than 200 balls
      const since = Math.max(0, (demoMatch?.scoreboard?.lastSeq ?? 0) - 200);

      const [ballsRes, lbRes, chatRes, sumRes] = await Promise.all([
        fetch(`/api/matches/${MATCH_ID}/balls?since=${since}`),
        fetch(`/api/matches/${MATCH_ID}/leaderboard`),
        fetch(`/api/matches/${MATCH_ID}/chat`),
        fetch(`/api/matches/${MATCH_ID}/summary`),
      ]);
      if (!ballsRes.ok) {
        throw new Error('Failed to load match data');
      }

      if (demoMatch?.scoreboard) setBaseScoreboard(demoMatch.scoreboard);

      const ballsJson = (await ballsRes.json()) as { balls: BallRecord[] };
      setBalls(ballsJson.balls);

      if (demoMatch?.scoreboard) {
        localStorage.setItem(
          OFFLINE_SNAPSHOT_KEY,
          JSON.stringify({
            scoreboard: demoMatch.scoreboard,
            balls: ballsJson.balls,
          }),
        );
      }

      if (lbRes.ok) {
        const lbJson = (await lbRes.json()) as { leaderboard: LeaderboardEntry[] };
        setLeaderboard(lbJson.leaderboard);
      }
      if (chatRes.ok) {
        const chatJson = (await chatRes.json()) as { messages: ChatMessage[] };
        setChatMessages(chatJson.messages);
      }
      if (sumRes.ok) {
        const sumJson = (await sumRes.json()) as { summaries: InningsSummary[] };
        setSummaries(sumJson.summaries);
      }
    } catch (err) {
      const cachedRaw = localStorage.getItem(OFFLINE_SNAPSHOT_KEY);
      if (cachedRaw) {
        try {
          const cached = JSON.parse(cachedRaw) as {
            scoreboard: MatchScoreboard;
            balls: BallRecord[];
          };
          setBaseScoreboard(cached.scoreboard);
          setBalls(cached.balls);
          return;
        } catch {
          // Ignore corrupt snapshot
        }
      }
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

  const handleBall = useCallback(
    (incoming: BallRecord) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === incoming.seq)) return prev;
        if (
          alertsEnabled &&
          incoming.is_wicket &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          new Notification('WICKET! Krikbuzz Live', {
            body: `${incoming.batter} is ${incoming.wicket_type || 'out'} off ${incoming.bowler}!`,
          });
        }
        return [...prev.slice(-199), incoming];
      });
    },
    [alertsEnabled],
  );

  const handleCommentary = useCallback((seq: number, commentary: string) => {
    setBalls((prev) =>
      prev.map((b) => (b.seq === seq ? { ...b, commentary } : b)),
    );
  }, []);

  const handleChat = useCallback((msg: ChatMessage) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-49), msg];
    });
  }, []);

  const handleSummary = useCallback((summary: InningsSummary) => {
    setSummaries((prev) => {
      const rest = prev.filter((s) => s.innings !== summary.innings);
      return [...rest, summary].sort((a, b) => a.innings - b.innings);
    });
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
    onLeaderboard: setLeaderboard,
    onChat: handleChat,
    onInningsSummary: handleSummary,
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

  const handleToggleAlerts = async () => {
    if (typeof Notification === 'undefined') return;
    if (alertsEnabled) {
      setAlertsEnabled(false);
      return;
    }
    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (perm === 'granted') {
      setAlertsEnabled(true);
    }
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

  const tabs: Array<{ id: MobileTab; label: string }> = [
    { id: 'feed', label: 'Feed' },
    { id: 'predict', label: 'Predict' },
    { id: 'chat', label: 'Chat' },
    { id: 'ask', label: 'Ask AI' },
  ];

  return (
    <div className="min-h-screen text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-[var(--accent-floodlight)] focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-slate-950"
      >
        Skip to match content
      </a>
      <header className="sticky top-0 z-30 border-b border-[var(--border-stadium)] bg-[var(--bg-stadium)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 sm:px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="font-display inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-pitch)] text-base font-extrabold text-slate-950">
              KB
            </span>
            <h1 className="font-display truncate text-xl sm:text-2xl font-bold tracking-wide text-[var(--text-primary)]">
              Krikbuzz Live
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {typeof Notification !== 'undefined' && (
              <button
                type="button"
                onClick={() => void handleToggleAlerts()}
                aria-pressed={alertsEnabled}
                title="Toggle wicket push notifications"
                className={`min-h-[44px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  alertsEnabled
                    ? 'border-[var(--accent-floodlight)]/50 bg-[var(--accent-floodlight)]/15 text-[var(--accent-floodlight)]'
                    : 'border-[var(--border-stadium)] text-[var(--text-muted)] hover:bg-[var(--bg-card)]'
                }`}
              >
                {alertsEnabled ? 'Wickets On' : 'Alerts'}
              </button>
            )}

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={handleSimulateBall}
                disabled={simulating}
                className="min-h-[44px] rounded-lg border border-[var(--accent-floodlight)]/40 bg-[var(--accent-floodlight)]/15 px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-floodlight)] hover:opacity-90 disabled:opacity-50"
              >
                {simulating ? 'Ticking...' : '+1 Ball'}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-[var(--text-muted)]">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="min-h-[44px] rounded-lg border border-[var(--border-stadium)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-card)]"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="min-h-[44px] rounded-lg bg-[var(--accent-pitch)] px-3 py-1.5 text-xs font-semibold text-slate-950 hover:opacity-90"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl space-y-4 px-3 sm:px-4 py-4 sm:py-6">
        <ScoreboardCard scoreboard={scoreboard} wsStatus={wsStatus} balls={balls} />

        <div
          role="tablist"
          aria-label="Match sections"
          className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--border-stadium)] bg-[var(--bg-card)] p-1 lg:hidden"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] rounded-lg py-2 text-xs font-semibold transition ${
                activeTab === tab.id
                  ? 'bg-[var(--accent-pitch)] text-slate-950'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="lg:grid lg:grid-cols-12 lg:gap-4 space-y-4 lg:space-y-0">
          <div className={`lg:col-span-7 space-y-4 ${activeTab === 'feed' ? 'block' : 'hidden lg:block'}`}>
            <BallFeed
              balls={balls}
              cycle={scoreboard.cycle}
              loading={loading}
              error={error}
              onRetry={loadInitialMatch}
            />
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className={activeTab === 'predict' ? 'block' : 'hidden lg:block'}>
              <PredictionsPanel
                matchId={MATCH_ID}
                scoreboard={scoreboard}
                balls={balls}
                leaderboard={leaderboard}
                token={token}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
            </div>

            <div className={activeTab === 'chat' ? 'block' : 'hidden lg:block'}>
              <ChatPanel
                matchId={MATCH_ID}
                messages={chatMessages}
                token={token}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
            </div>

            <div className={activeTab === 'ask' ? 'block' : 'hidden lg:block'}>
              <AskPanel matchId={MATCH_ID} summaries={summaries} />
            </div>
          </div>
        </div>
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
