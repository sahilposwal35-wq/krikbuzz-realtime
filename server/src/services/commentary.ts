import crypto from 'node:crypto';
import { pool } from '../db.js';
import { formatOvers, type BallRecord } from '../engine/cricket.js';
import { broadcastMatchEvent } from '../ws/hub.js';
import { generateText } from './llm.js';

export function hashBall(ball: BallRecord): string {
  const canonical = JSON.stringify({
    innings: ball.innings,
    over_number: ball.over_number,
    ball_in_over: ball.ball_in_over,
    is_legal: ball.is_legal,
    batter: ball.batter,
    bowler: ball.bowler,
    runs_batter: ball.runs_batter,
    runs_extras: ball.runs_extras,
    extra_type: ball.extra_type,
    is_wicket: ball.is_wicket,
    wicket_type: ball.wicket_type,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function hasOnlyAllowedNumbers(
  text: string,
  allowedNumbers: Set<number>,
): boolean {
  const matches = text.match(/\b\d+\b/g);
  if (!matches) return true;
  return matches.every((token) => allowedNumbers.has(Number(token)));
}

function cleanPlainText(text: string): string {
  return text
    .replace(/[*_`#]/g, '')
    .replace(/[—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildTemplateCommentary(ball: BallRecord): string {
  if (ball.is_wicket) {
    const dismissal = ball.wicket_type ? ball.wicket_type.replace('_', ' ') : 'out';
    return `WICKET! ${ball.batter} is ${dismissal} off ${ball.bowler}!`;
  }
  if (ball.extra_type === 'WD') {
    return `Wide down the leg side by ${ball.bowler}, ${ball.runs_extras} extra(s) added.`;
  }
  if (ball.extra_type === 'NB') {
    const batPart = ball.runs_batter > 0 ? ` and ${ball.runs_batter} off the bat` : '';
    return `No-ball from ${ball.bowler}! Free hit next${batPart}.`;
  }
  if (ball.extra_type === 'B' || ball.extra_type === 'LB') {
    const label = ball.extra_type === 'B' ? 'Byes' : 'Leg byes';
    return `${label}: ${ball.batter} and ${ball.non_striker || 'partner'} scamper ${ball.runs_extras}.`;
  }
  if (ball.runs_batter === 6) {
    return `SIX! ${ball.batter} launches ${ball.bowler} into the stands!`;
  }
  if (ball.runs_batter === 4) {
    return `FOUR! ${ball.batter} threads the gap off ${ball.bowler}.`;
  }
  if (ball.runs_batter === 0) {
    return `Dot ball. Tight line from ${ball.bowler} to ${ball.batter}.`;
  }
  return `${ball.batter} works ${ball.bowler} for ${ball.runs_batter} run${ball.runs_batter === 1 ? '' : 's'}.`;
}

export async function generateBallCommentaryText(
  ball: BallRecord,
): Promise<string> {
  const ballHash = hashBall(ball);

  const cached = await pool.query<{ text: string }>(
    'SELECT text FROM commentary_cache WHERE ball_hash = $1',
    [ballHash],
  );
  if (cached.rows.length > 0) {
    return cached.rows[0].text;
  }

  let commentary: string | null = null;
  const hasLlm =
    Boolean(process.env.GEMINI_API_KEY?.trim()) ||
    Boolean(process.env.GROQ_API_KEY?.trim());

  if (hasLlm) {
    const allowedNumbers = new Set<number>([
      ball.runs_batter,
      ball.runs_extras,
      ball.runs_batter + ball.runs_extras,
      ball.over_number,
      ball.ball_in_over,
    ]);

    const llmLine = await generateText({
      systemPrompt:
        'Write a crisp, exciting 1-line cricket commentary for this single delivery. Use ONLY facts in the JSON. Do not invent any new numbers or stats.',
      userPrompt: JSON.stringify({
        over: ball.over_number,
        ball: ball.ball_in_over,
        batter: ball.batter,
        bowler: ball.bowler,
        runs_batter: ball.runs_batter,
        runs_extras: ball.runs_extras,
        extra_type: ball.extra_type,
        is_wicket: ball.is_wicket,
        wicket_type: ball.wicket_type,
      }),
      timeoutMs: 2500,
      temperature: 0.4,
    });

    if (
      llmLine &&
      llmLine.length <= 220 &&
      hasOnlyAllowedNumbers(llmLine, allowedNumbers)
    ) {
      commentary = cleanPlainText(llmLine);
    }
  }

  if (commentary !== null) {
    await pool.query(
      `INSERT INTO commentary_cache (ball_hash, text)
       VALUES ($1, $2)
       ON CONFLICT (ball_hash) DO NOTHING`,
      [ballHash, commentary],
    );
    return commentary;
  }

  return buildTemplateCommentary(ball);
}

export function scheduleBallCommentary(matchId: string, ball: BallRecord): void {
  void (async () => {
    try {
      const commentary = await generateBallCommentaryText(ball);
      await pool.query(
        'UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2',
        [matchId, ball.seq, commentary],
      );
      await broadcastMatchEvent(matchId, {
        type: 'commentary',
        seq: ball.seq,
        commentary,
      });
    } catch (err) {
      console.error('Async ball commentary error:', err);
    }
  })();
}

export interface InningsSummaryFacts {
  innings: number;
  battingTeam: string;
  totals: { runs: number; wickets: number; legal_balls: number; extras: number };
  topBatter?: { batter: string; runs: number; balls: number };
  topBowler?: { bowler: string; wickets: number; runs_conceded: number };
}

export async function buildInningsHighlights(
  facts: InningsSummaryFacts,
): Promise<string[]> {
  const { innings, battingTeam, totals, topBatter, topBowler } = facts;
  const overs = formatOvers(totals.legal_balls);
  const template: string[] = [
    `${battingTeam} finished Innings ${innings} on ${totals.runs}/${totals.wickets} in ${overs} overs (${totals.extras} extras).`,
    topBatter
      ? `Top batter: ${topBatter.batter} with ${topBatter.runs} runs off ${topBatter.balls} balls.`
      : `No batter statistics recorded in Innings ${innings}.`,
    topBowler
      ? `Top bowler: ${topBowler.bowler} with ${topBowler.wickets}/${topBowler.runs_conceded}.`
      : `No bowler statistics recorded in Innings ${innings}.`,
  ];

  const hasLlm =
    Boolean(process.env.GEMINI_API_KEY?.trim()) ||
    Boolean(process.env.GROQ_API_KEY?.trim());
  if (!hasLlm) return template;

  const allowed = new Set<number>([
    innings,
    totals.runs,
    totals.wickets,
    Math.floor(totals.legal_balls / 6),
    totals.legal_balls % 6,
    totals.extras,
  ]);
  if (topBatter) {
    allowed.add(topBatter.runs);
    allowed.add(topBatter.balls);
  }
  if (topBowler) {
    allowed.add(topBowler.wickets);
    allowed.add(topBowler.runs_conceded);
  }

  const raw = await generateText({
    systemPrompt:
      'Return ONLY a JSON array of 3 concise cricket innings highlight strings using ONLY the facts and numbers provided. Do not invent any new numbers.',
    userPrompt: JSON.stringify({
      innings,
      battingTeam,
      runs: totals.runs,
      wickets: totals.wickets,
      overs,
      extras: totals.extras,
      topBatter,
      topBowler,
    }),
    timeoutMs: 3000,
    temperature: 0.3,
  });

  if (!raw) return template;

  try {
    const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(cleaned) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed.every(
        (line) =>
          typeof line === 'string' &&
          line.trim().length > 0 &&
          hasOnlyAllowedNumbers(line, allowed),
      )
    ) {
      return parsed.map((line: string) => cleanPlainText(line));
    }
  } catch {
    // Fall back to deterministic template if LLM output is not valid JSON
  }

  return template;
}

export function scheduleInningsSummary(
  matchId: string,
  cycle: number,
  innings: number,
  battingTeam: string,
): void {
  void (async () => {
    try {
      const totalsRes = await pool.query<{
        runs: number;
        wickets: number;
        legal_balls: number;
        extras: number;
      }>(
        `SELECT
           COALESCE(SUM(runs_batter + runs_extras), 0)::int AS runs,
           COUNT(*) FILTER (WHERE is_wicket)::int AS wickets,
           COUNT(*) FILTER (WHERE is_legal)::int AS legal_balls,
           COALESCE(SUM(runs_extras), 0)::int AS extras
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
        [matchId, cycle, innings],
      );

      const topBatterRes = await pool.query<{
        batter: string;
        runs: number;
        balls: number;
      }>(
        `SELECT
           batter,
           COALESCE(SUM(runs_batter), 0)::int AS runs,
           COUNT(*) FILTER (WHERE extra_type IS DISTINCT FROM 'WD')::int AS balls
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3
         GROUP BY batter
         ORDER BY runs DESC, balls ASC
         LIMIT 1`,
        [matchId, cycle, innings],
      );

      const topBowlerRes = await pool.query<{
        bowler: string;
        wickets: number;
        runs_conceded: number;
      }>(
        `SELECT
           bowler,
           COUNT(*) FILTER (WHERE is_wicket AND wicket_type IS DISTINCT FROM 'run_out')::int AS wickets,
           COALESCE(SUM(CASE WHEN extra_type IN ('B', 'LB') THEN 0 ELSE runs_batter + runs_extras END), 0)::int AS runs_conceded
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3
         GROUP BY bowler
         ORDER BY wickets DESC, runs_conceded ASC
         LIMIT 1`,
        [matchId, cycle, innings],
      );

      const highlights = await buildInningsHighlights({
        innings,
        battingTeam,
        totals: totalsRes.rows[0],
        topBatter: topBatterRes.rows[0],
        topBowler: topBowlerRes.rows[0],
      });

      await pool.query(
        `INSERT INTO innings_summaries (match_id, cycle, innings, highlights)
         VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (match_id, cycle, innings)
         DO UPDATE SET highlights = EXCLUDED.highlights`,
        [matchId, cycle, innings, JSON.stringify(highlights)],
      );

      await broadcastMatchEvent(matchId, {
        type: 'innings_summary',
        innings,
        highlights,
      });
    } catch (err) {
      console.error('Innings summary error:', err);
    }
  })();
}
