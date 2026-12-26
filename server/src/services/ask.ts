import { pool } from '../db.js';
import { computeMatchState, type BallRecord, TEAM_A_BATTERS, TEAM_B_BATTERS } from '../engine/cricket.js';
import { generateText } from './llm.js';

export type AskIntent =
  | 'SCORE'
  | 'TOP_SCORER'
  | 'BEST_BOWLER'
  | 'PARTNERSHIP'
  | 'EXTRAS'
  | 'WICKETS'
  | 'STATUS'
  | 'UNSUPPORTED';

const VALID_INTENTS = new Set<AskIntent>([
  'SCORE',
  'TOP_SCORER',
  'BEST_BOWLER',
  'PARTNERSHIP',
  'EXTRAS',
  'WICKETS',
  'STATUS',
  'UNSUPPORTED',
]);

const REFUSAL_MESSAGE =
  'I can only answer questions about the current match stats (score, top scorer, bowling figures, extras, wickets, partnership, and live status). That information is not available in the match data.';

export function classifyIntentByRules(question: string): AskIntent | null {
  const q = question.toLowerCase();

  if (
    /\b(weather|rain|temperature|forecast|age|old|born|birthday|salary|net worth|wife|stadium|capacity|tomorrow|who will win|predict|umpire name|toss|required (run )?rate|rrr|first innings|second innings|earlier innings|previous innings|six(es)?|four(s)?|boundar(y|ies)|strike rate|economy|powerplay|last (match|over|ball)|previous (match|over|ball))\b/.test(
      q,
    )
  ) {
    return 'UNSUPPORTED';
  }
  if (/\b(top scorer|highest scorer|most runs|leading run|best batter|top batter)\b/.test(q)) {
    return 'TOP_SCORER';
  }
  if (/\b(best bowler|most wickets|bowling figures|leading wicket|top bowler)\b/.test(q)) {
    return 'BEST_BOWLER';
  }
  if (/\b(partnership|stand)\b/.test(q)) {
    return 'PARTNERSHIP';
  }
  if (/\b(extra|extras|wide|wides|no ball|no-ball|byes|leg byes)\b/.test(q)) {
    return 'EXTRAS';
  }
  if (/\b(wicket|wickets|fall of wickets|dismissed|who got out|out batters)\b/.test(q)) {
    return 'WICKETS';
  }
  if (/\b(who is batting|who is bowling|striker|non-striker|free hit|current bowler|status)\b/.test(q)) {
    return 'STATUS';
  }
  if (/\b(score|runs|overs|run rate|target|chasing|need to win)\b/.test(q)) {
    return 'SCORE';
  }

  return null;
}

async function classifyIntent(question: string): Promise<AskIntent> {
  const ruleIntent = classifyIntentByRules(question);
  if (ruleIntent !== null) {
    return ruleIntent;
  }

  const hasLlm =
    Boolean(process.env.GEMINI_API_KEY?.trim()) ||
    Boolean(process.env.GROQ_API_KEY?.trim());

  if (!hasLlm) {
    return 'UNSUPPORTED';
  }

  const llmIntent = await generateText({
    systemPrompt:
      'Classify the cricket match question into exactly one intent from: SCORE, TOP_SCORER, BEST_BOWLER, PARTNERSHIP, EXTRAS, WICKETS, STATUS, UNSUPPORTED. Reply with ONLY the intent name.',
    userPrompt: question,
    timeoutMs: 2000,
    temperature: 0,
  });

  const normalized = llmIntent?.trim().toUpperCase() as AskIntent | undefined;
  if (normalized && VALID_INTENTS.has(normalized)) {
    return normalized;
  }
  return 'UNSUPPORTED';
}

const PLAYERS = [...new Set([...TEAM_A_BATTERS, ...TEAM_B_BATTERS])];

export function findPlayers(question: string): string[] {
  const q = question.toLowerCase();
  const full = PLAYERS.filter((p) => q.includes(p.toLowerCase()));
  if (full.length > 0) return full;
  return PLAYERS.filter((p) => new RegExp(`\\b${p.split(' ').pop()}\\b`, 'i').test(question));
}

async function answerPlayerQuestion(
  matchId: string,
  cycle: number,
  player: string,
  question: string,
): Promise<string> {
  const bowling = /\b(wickets?|bowl\w*|conceded)\b/i.test(question);
  if (!bowling && !/\b(runs?|score[ds]?|balls?|batting)\b/i.test(question)) return REFUSAL_MESSAGE;

  if (bowling) {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS balls,
         COUNT(*) FILTER (WHERE is_wicket AND wicket_type IS DISTINCT FROM 'run_out')::int AS wickets,
         COALESCE(SUM(runs_batter + CASE WHEN extra_type IN ('WD','NB') THEN runs_extras ELSE 0 END), 0)::int AS runs
       FROM balls WHERE match_id = $1 AND cycle = $2 AND bowler = $3`,
      [matchId, cycle, player],
    );
    const r = rows[0];
    return r.balls ? `${player} has ${r.wickets} wickets for ${r.runs} runs.` : `${player} has not bowled yet.`;
  }

  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS deliveries,
       COUNT(*) FILTER (WHERE extra_type IS DISTINCT FROM 'WD')::int AS balls,
       COALESCE(SUM(runs_batter), 0)::int AS runs
     FROM balls WHERE match_id = $1 AND cycle = $2 AND batter = $3`,
    [matchId, cycle, player],
  );
  const r = rows[0];
  return r.deliveries ? `${player} has ${r.runs} runs off ${r.balls} balls.` : `${player} has not faced a ball yet.`;
}

export async function answerMatchQuestion(
  matchId: string,
  question: string,
): Promise<string | null> {
  const matchRes = await pool.query<{
    id: string;
    team_a: string;
    team_b: string;
    status: 'live' | 'completed';
    cycle: number;
    overs_limit: number;
    last_seq: number;
  }>('SELECT id, team_a, team_b, status, cycle, overs_limit, last_seq FROM matches WHERE id = $1', [
    matchId,
  ]);

  if (matchRes.rows.length === 0) {
    return null;
  }

  const match = matchRes.rows[0];
  if (/\b(required (run )?rate|first innings|second innings|last (match|over|ball))\b/i.test(question)) {
    return REFUSAL_MESSAGE;
  }
  const players = findPlayers(question);
  if (players.length > 0 && classifyIntentByRules(question) !== 'UNSUPPORTED') {
    if (players.length > 1) return `Which player do you mean: ${players.join(' or ')}?`;
    return answerPlayerQuestion(match.id, match.cycle, players[0], question);
  }
  const intent = await classifyIntent(question);

  if (intent === 'UNSUPPORTED') {
    return REFUSAL_MESSAGE;
  }

  const ballsRes = await pool.query<BallRecord>(
    'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
    [matchId, match.cycle],
  );
  const balls = ballsRes.rows;

  const state = computeMatchState(
    {
      matchId: match.id,
      teamA: match.team_a,
      teamB: match.team_b,
      cycle: match.cycle,
      oversLimit: match.overs_limit,
      lastSeq: match.last_seq,
    },
    balls,
  );

  const activeInn =
    state.innings.find((i) => i.innings === state.currentInnings) ??
    state.innings[0];

  switch (intent) {
    case 'SCORE': {
      const targetNote =
        state.target !== null
          ? ` Target is ${state.target} (${Math.max(0, state.target - activeInn.runs)} needed).`
          : '';
      return `${activeInn.battingTeam} are ${activeInn.runs}/${activeInn.wickets} in ${activeInn.overs} overs (run rate ${activeInn.runRate}).${targetNote}`;
    }

    case 'TOP_SCORER': {
      const res = await pool.query<{ batter: string; runs: number; balls: number }>(
        `SELECT
           batter,
           COALESCE(SUM(runs_batter), 0)::int AS runs,
           COUNT(*) FILTER (WHERE extra_type IS DISTINCT FROM 'WD')::int AS balls
         FROM balls
         WHERE match_id = $1 AND cycle = $2
         GROUP BY batter
         ORDER BY runs DESC, balls ASC
         LIMIT 1`,
        [matchId, match.cycle],
      );
      const top = res.rows[0];
      if (!top) {
        return 'No deliveries have been bowled yet in the current cycle.';
      }
      return `Top scorer is ${top.batter} with ${top.runs} runs off ${top.balls} balls.`;
    }

    case 'BEST_BOWLER': {
      const res = await pool.query<{
        bowler: string;
        wickets: number;
        runs_conceded: number;
      }>(
        `SELECT
           bowler,
           COUNT(*) FILTER (WHERE is_wicket AND wicket_type IS DISTINCT FROM 'run_out')::int AS wickets,
           COALESCE(SUM(CASE WHEN extra_type IN ('B', 'LB') THEN 0 ELSE runs_batter + runs_extras END), 0)::int AS runs_conceded
         FROM balls
         WHERE match_id = $1 AND cycle = $2
         GROUP BY bowler
         ORDER BY wickets DESC, runs_conceded ASC
         LIMIT 1`,
        [matchId, match.cycle],
      );
      const best = res.rows[0];
      if (!best) {
        return 'No bowling figures recorded yet in the current cycle.';
      }
      return `Best bowling figures: ${best.bowler} with ${best.wickets}/${best.runs_conceded}.`;
    }

    case 'PARTNERSHIP': {
      const innBalls = balls.filter((b) => b.innings === state.currentInnings);
      let lastWicketIdx = -1;
      for (let i = innBalls.length - 1; i >= 0; i--) {
        if (innBalls[i].is_wicket) {
          lastWicketIdx = i;
          break;
        }
      }
      const partnerBalls = innBalls.slice(lastWicketIdx + 1);
      const runs = partnerBalls.reduce(
        (sum, b) => sum + b.runs_batter + b.runs_extras,
        0,
      );
      const legalCount = partnerBalls.filter((b) => b.is_legal).length;
      return `Current partnership between ${state.striker} and ${state.nonStriker} is ${runs} runs off ${legalCount} legal balls.`;
    }

    case 'EXTRAS': {
      const res = await pool.query<{
        total: number;
        wd: number;
        nb: number;
        b: number;
        lb: number;
      }>(
        `SELECT
           COALESCE(SUM(runs_extras), 0)::int AS total,
           COALESCE(SUM(runs_extras) FILTER (WHERE extra_type = 'WD'), 0)::int AS wd,
           COALESCE(SUM(runs_extras) FILTER (WHERE extra_type = 'NB'), 0)::int AS nb,
           COALESCE(SUM(runs_extras) FILTER (WHERE extra_type = 'B'), 0)::int AS b,
           COALESCE(SUM(runs_extras) FILTER (WHERE extra_type = 'LB'), 0)::int AS lb
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
        [matchId, match.cycle, state.currentInnings],
      );
      const e = res.rows[0];
      return `Innings ${state.currentInnings} extras: ${e.total} (WD ${e.wd}, NB ${e.nb}, B ${e.b}, LB ${e.lb}).`;
    }

    case 'WICKETS': {
      const wickets = balls.filter(
        (b) => b.innings === state.currentInnings && b.is_wicket,
      );
      if (wickets.length === 0) {
        return `No wickets have fallen in Innings ${state.currentInnings}.`;
      }
      const list = wickets
        .map(
          (w) =>
            `${w.player_out || w.batter} (${w.wicket_type || 'out'}, ${w.over_number}.${w.ball_in_over})`,
        )
        .join(', ');
      return `Innings ${state.currentInnings} wickets (${wickets.length}): ${list}.`;
    }

    case 'STATUS': {
      const freeHitNote = state.freeHit ? ' Next delivery is a FREE HIT.' : '';
      return `${activeInn.battingTeam} ${activeInn.runs}/${activeInn.wickets} (${activeInn.overs}). Striker: ${state.striker}, Non-striker: ${state.nonStriker}, Bowler: ${state.bowler}.${freeHitNote}`;
    }

    default:
      return REFUSAL_MESSAGE;
  }
}
