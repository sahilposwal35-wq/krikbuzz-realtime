import type { BallRecord, InningsState, MatchScoreboard } from '../types.ts';

function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return Number(((runs / legalBalls) * 6).toFixed(2));
}

function shouldRotateStrike(ball: BallRecord): boolean {
  let runningRuns = ball.runs_batter;
  if (ball.extra_type === 'B' || ball.extra_type === 'LB') {
    runningRuns += ball.runs_extras;
  } else if (ball.extra_type === 'WD' || ball.extra_type === 'NB') {
    runningRuns += Math.max(0, ball.runs_extras - 1);
  }
  return runningRuns % 2 === 1;
}

export function deriveScoreboardFromBalls(
  base: MatchScoreboard,
  allBalls: BallRecord[],
): MatchScoreboard {
  if (allBalls.length === 0) {
    return base;
  }

  const activeCycle = Math.max(
    base.cycle,
    ...allBalls.map((b) => b.cycle),
  );
  const cycleBalls = allBalls
    .filter((b) => b.cycle === activeCycle)
    .sort((a, b) => a.seq - b.seq);

  if (cycleBalls.length === 0) {
    return base;
  }

  const inn1: InningsState = {
    innings: 1,
    battingTeam: base.teamA,
    bowlingTeam: base.teamB,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: 0,
    isAllOut: false,
    isComplete: false,
  };

  const inn2: InningsState = {
    innings: 2,
    battingTeam: base.teamB,
    bowlingTeam: base.teamA,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: 0,
    isAllOut: false,
    isComplete: false,
  };

  const inningsList: InningsState[] = [inn1];
  let activeInnings = 1;
  let target: number | null = null;
  let status: 'live' | 'completed' = 'live';
  let striker = base.striker;
  let nonStriker = base.nonStriker;
  let bowler = base.bowler;
  let freeHit = false;
  let lastSeq = base.lastSeq;

  for (const ball of cycleBalls) {
    lastSeq = Math.max(lastSeq, ball.seq);
    if (ball.innings === 2 && activeInnings === 1) {
      inn1.isComplete = true;
      target = inn1.runs + 1;
      activeInnings = 2;
      inningsList.push(inn2);
      freeHit = false;
    }

    const inn = ball.innings === 1 ? inn1 : inn2;
    inn.runs += ball.runs_batter + ball.runs_extras;
    inn.extras += ball.runs_extras;
    if (ball.is_legal) inn.legalBalls += 1;
    inn.overs = formatOvers(inn.legalBalls);
    inn.runRate = computeRunRate(inn.runs, inn.legalBalls);
    if (ball.is_wicket) inn.wickets += 1;

    if (ball.extra_type === 'NB') {
      freeHit = true;
    } else if (ball.is_legal) {
      freeHit = false;
    }

    striker = ball.batter;
    nonStriker = ball.non_striker || nonStriker;
    bowler = ball.bowler;

    if (shouldRotateStrike(ball)) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
    }

    if (inn.wickets >= 10) {
      inn.isAllOut = true;
      inn.isComplete = true;
    }
    if (inn.legalBalls >= base.oversLimit * 6) {
      inn.isComplete = true;
    }
    if (ball.innings === 2 && target !== null && inn.runs >= target) {
      inn.isComplete = true;
      status = 'completed';
    }
    if (ball.is_legal && inn.legalBalls % 6 === 0 && !inn.isComplete) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
    }
    if (ball.innings === 1 && inn.isComplete) {
      target = inn.runs + 1;
    }
    if (ball.innings === 2 && inn.isComplete) {
      status = 'completed';
    }
  }

  if (activeInnings === 1 && inn1.isComplete && status === 'live') {
    activeInnings = 2;
    inningsList.push(inn2);
    freeHit = false;
  }

  const activeInnObj = activeInnings === 1 ? inn1 : inn2;
  const currentOver = Math.min(
    base.oversLimit,
    Math.floor(activeInnObj.legalBalls / 6) + 1,
  );

  return {
    ...base,
    status,
    cycle: activeCycle,
    currentInnings: activeInnings,
    currentOver,
    lastSeq,
    target,
    innings: inningsList,
    striker,
    nonStriker,
    bowler,
    freeHit,
  };
}
