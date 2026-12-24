export type ExtraType = 'WD' | 'NB' | 'B' | 'LB';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped';

export interface BallRecord {
  id?: number;
  match_id: string;
  seq: number;
  cycle: number;
  innings: number;
  over_number: number;
  ball_in_over: number;
  is_legal: boolean;
  batter: string;
  non_striker: string;
  bowler: string;
  runs_batter: number;
  runs_extras: number;
  extra_type: ExtraType | null;
  is_wicket: boolean;
  wicket_type: WicketType | null;
  player_out: string | null;
  commentary?: string | null;
  created_at?: string;
}

export interface InningsState {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  isAllOut: boolean;
  isComplete: boolean;
}

export interface MatchState {
  matchId: string;
  teamA: string;
  teamB: string;
  status: 'live' | 'completed';
  cycle: number;
  currentInnings: number;
  currentOver: number;
  lastSeq: number;
  oversLimit: number;
  target: number | null;
  innings: InningsState[];
  striker: string;
  nonStriker: string;
  bowler: string;
  freeHit: boolean;
  nextBatterIndex: number;
  bowlerLegalBalls: number;
}

export const TEAM_A_BATTERS = [
  'R. Sharma',
  'S. Gill',
  'V. Kohli',
  'S. Yadav',
  'R. Pant',
  'H. Pandya',
  'R. Jadeja',
  'A. Patel',
  'K. Yadav',
  'J. Bumrah',
  'M. Siraj',
];

export const TEAM_A_BOWLERS = [
  'J. Bumrah',
  'M. Siraj',
  'H. Pandya',
  'A. Patel',
  'K. Yadav',
];

export const TEAM_B_BATTERS = [
  'T. Head',
  'M. Marsh',
  'S. Smith',
  'G. Maxwell',
  'M. Stoinis',
  'T. David',
  'J. Inglis',
  'P. Cummins',
  'M. Starc',
  'A. Zampa',
  'J. Hazlewood',
];

export const TEAM_B_BOWLERS = [
  'M. Starc',
  'J. Hazlewood',
  'P. Cummins',
  'A. Zampa',
  'M. Stoinis',
];

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return Number(((runs / legalBalls) * 6).toFixed(2));
}

function getLineup(teamA: string, teamB: string, innings: number) {
  if (innings === 1) {
    return {
      battingTeam: teamA,
      bowlingTeam: teamB,
      batters: TEAM_A_BATTERS,
      bowlers: TEAM_B_BOWLERS,
    };
  }
  return {
    battingTeam: teamB,
    bowlingTeam: teamA,
    batters: TEAM_B_BATTERS,
    bowlers: TEAM_A_BOWLERS,
  };
}

function createInitialInnings(
  teamA: string,
  teamB: string,
  inningsNum: number,
): InningsState {
  const lineup = getLineup(teamA, teamB, inningsNum);
  return {
    innings: inningsNum,
    battingTeam: lineup.battingTeam,
    bowlingTeam: lineup.bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: 0,
    isAllOut: false,
    isComplete: false,
  };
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

export function computeMatchState(
  params: {
    matchId: string;
    teamA: string;
    teamB: string;
    cycle: number;
    oversLimit: number;
    lastSeq: number;
  },
  cycleBalls: BallRecord[],
): MatchState {
  const innings1 = createInitialInnings(params.teamA, params.teamB, 1);
  const innings2 = createInitialInnings(params.teamA, params.teamB, 2);
  const inningsList: InningsState[] = [innings1];

  let activeInnings = 1;
  let lineup = getLineup(params.teamA, params.teamB, 1);
  let striker = lineup.batters[0];
  let nonStriker = lineup.batters[1];
  let nextBatterIndex = 2;
  let bowler = lineup.bowlers[0];
  let freeHit = false;
  let status: 'live' | 'completed' = 'live';
  let target: number | null = null;

  for (const ball of cycleBalls) {
    if (ball.innings === 2 && activeInnings === 1) {
      innings1.isComplete = true;
      target = innings1.runs + 1;
      activeInnings = 2;
      inningsList.push(innings2);
      lineup = getLineup(params.teamA, params.teamB, 2);
      striker = lineup.batters[0];
      nonStriker = lineup.batters[1];
      nextBatterIndex = 2;
      bowler = lineup.bowlers[0];
      freeHit = false;
    }

    const inn = ball.innings === 1 ? innings1 : innings2;
    const totalBallRuns = ball.runs_batter + ball.runs_extras;
    inn.runs += totalBallRuns;
    inn.extras += ball.runs_extras;

    if (ball.is_legal) {
      inn.legalBalls += 1;
    }
    inn.overs = formatOvers(inn.legalBalls);
    inn.runRate = computeRunRate(inn.runs, inn.legalBalls);

    if (ball.is_wicket) {
      inn.wickets += 1;
    }

    if (ball.extra_type === 'NB') {
      freeHit = true;
    } else if (ball.is_legal) {
      freeHit = false;
    }

    striker = ball.batter;
    nonStriker = ball.non_striker || nonStriker;
    bowler = ball.bowler;

    if (ball.is_wicket) {
      const outPlayer = ball.player_out || striker;
      if (nextBatterIndex < lineup.batters.length) {
        const incoming = lineup.batters[nextBatterIndex];
        nextBatterIndex += 1;
        if (outPlayer === nonStriker) {
          nonStriker = incoming;
        } else {
          striker = incoming;
        }
      }
      if (inn.wickets >= 10) {
        inn.isAllOut = true;
        inn.isComplete = true;
      }
    }

    if (shouldRotateStrike(ball)) {
      const tmp = striker;
      striker = nonStriker;
      nonStriker = tmp;
    }

    const maxLegalBalls = params.oversLimit * 6;
    if (inn.legalBalls >= maxLegalBalls) {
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
      const overIdx = Math.floor(inn.legalBalls / 6);
      bowler = lineup.bowlers[overIdx % lineup.bowlers.length];
    }

    if (ball.innings === 1 && inn.isComplete) {
      target = inn.runs + 1;
    }
    if (ball.innings === 2 && inn.isComplete) {
      status = 'completed';
    }
  }

  // If innings 1 just completed on the last ball, advance pointer for next delivery
  if (activeInnings === 1 && innings1.isComplete && status === 'live') {
    activeInnings = 2;
    inningsList.push(innings2);
    lineup = getLineup(params.teamA, params.teamB, 2);
    striker = lineup.batters[0];
    nonStriker = lineup.batters[1];
    nextBatterIndex = 2;
    bowler = lineup.bowlers[0];
    freeHit = false;
  }

  const activeInnObj = activeInnings === 1 ? innings1 : innings2;
  const currentOver = Math.min(
    params.oversLimit,
    Math.floor(activeInnObj.legalBalls / 6) + 1,
  );

  return {
    matchId: params.matchId,
    teamA: params.teamA,
    teamB: params.teamB,
    status,
    cycle: params.cycle,
    currentInnings: activeInnings,
    currentOver,
    lastSeq: params.lastSeq,
    oversLimit: params.oversLimit,
    target,
    innings: inningsList,
    striker,
    nonStriker,
    bowler,
    freeHit,
    nextBatterIndex,
    bowlerLegalBalls: activeInnObj.legalBalls % 6,
  };
}

interface ScriptedEvent {
  runsBatter: number;
  runsExtras: number;
  extraType: ExtraType | null;
  isWicket: boolean;
  wicketType: WicketType | null;
}

const DEMO_SCRIPT: ScriptedEvent[] = [
  { runsBatter: 1, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 4, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 1, extraType: 'WD', isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 6, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 2, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 0, extraType: null, isWicket: true, wicketType: 'caught' },
  { runsBatter: 1, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 1, extraType: 'LB', isWicket: false, wicketType: null },
  { runsBatter: 4, runsExtras: 1, extraType: 'NB', isWicket: false, wicketType: null },
  { runsBatter: 6, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 1, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 0, extraType: null, isWicket: true, wicketType: 'run_out' },
  { runsBatter: 2, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 2, extraType: 'B', isWicket: false, wicketType: null },
  { runsBatter: 4, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 1, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
  { runsBatter: 0, runsExtras: 0, extraType: null, isWicket: true, wicketType: 'bowled' },
  { runsBatter: 3, runsExtras: 0, extraType: null, isWicket: false, wicketType: null },
];

export function generateNextDemoBall(
  state: MatchState,
  nextSeq: number,
  ballsInCycleCount: number,
): Omit<BallRecord, 'id' | 'created_at'> {
  const event = DEMO_SCRIPT[ballsInCycleCount % DEMO_SCRIPT.length];
  const isLegal = event.extraType !== 'WD' && event.extraType !== 'NB';

  const activeInn =
    state.innings.find((i) => i.innings === state.currentInnings) ??
    state.innings[0];
  const legalBallsSoFar = activeInn.legalBalls;
  const overNumber = Math.floor(legalBallsSoFar / 6) + 1;
  const ballInOver = isLegal
    ? (legalBallsSoFar % 6) + 1
    : (legalBallsSoFar % 6) + 1;

  // On a free hit, only run-out can dismiss a batter
  let isWicket = event.isWicket;
  let wicketType = event.wicketType;
  if (state.freeHit && isWicket && wicketType !== 'run_out') {
    isWicket = false;
    wicketType = null;
  }

  return {
    match_id: state.matchId,
    seq: nextSeq,
    cycle: state.cycle,
    innings: state.currentInnings,
    over_number: overNumber,
    ball_in_over: ballInOver,
    is_legal: isLegal,
    batter: state.striker,
    non_striker: state.nonStriker,
    bowler: state.bowler,
    runs_batter: event.runsBatter,
    runs_extras: event.runsExtras,
    extra_type: event.extraType,
    is_wicket: isWicket,
    wicket_type: wicketType,
    player_out: isWicket ? state.striker : null,
  };
}
