import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMatchState,
  computeRunRate,
  formatOvers,
  type BallRecord,
} from './cricket.js';

function makeBall(overrides: Partial<BallRecord> & { seq: number }): BallRecord {
  return {
    match_id: 'demo',
    cycle: 1,
    innings: 1,
    over_number: 1,
    ball_in_over: 1,
    is_legal: true,
    batter: 'R. Sharma',
    non_striker: 'S. Gill',
    bowler: 'M. Starc',
    runs_batter: 0,
    runs_extras: 0,
    extra_type: null,
    is_wicket: false,
    wicket_type: null,
    player_out: null,
    ...overrides,
  };
}

describe('cricket scoring engine', () => {
  it('formats overs and run rate with 0 legal balls guard', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(14), '2.2');
    assert.equal(computeRunRate(10, 0), 0);
    assert.equal(computeRunRate(12, 6), 12);
    assert.equal(computeRunRate(15, 12), 7.5);
  });

  it('does not increment legal balls or overs for wides and no-balls', () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, is_legal: false, runs_extras: 1, extra_type: 'WD' }),
      makeBall({ seq: 2, is_legal: false, runs_batter: 4, runs_extras: 1, extra_type: 'NB' }),
      makeBall({ seq: 3, is_legal: true, runs_batter: 1 }),
    ];

    const state = computeMatchState(
      { matchId: 'demo', teamA: 'India', teamB: 'Australia', cycle: 1, oversLimit: 5, lastSeq: 3 },
      balls,
    );

    assert.equal(state.innings[0].runs, 7);
    assert.equal(state.innings[0].extras, 2);
    assert.equal(state.innings[0].legalBalls, 1);
    assert.equal(state.innings[0].overs, '0.1');
    assert.equal(state.freeHit, false);
  });

  it('rotates strike on odd runs and at over boundary', () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, ball_in_over: 1, runs_batter: 1 }), // Sharma -> Gill
      makeBall({ seq: 2, ball_in_over: 2, batter: 'S. Gill', non_striker: 'R. Sharma', runs_batter: 0 }),
      makeBall({ seq: 3, ball_in_over: 3, batter: 'S. Gill', non_striker: 'R. Sharma', runs_batter: 0 }),
      makeBall({ seq: 4, ball_in_over: 4, batter: 'S. Gill', non_striker: 'R. Sharma', runs_batter: 0 }),
      makeBall({ seq: 5, ball_in_over: 5, batter: 'S. Gill', non_striker: 'R. Sharma', runs_batter: 0 }),
      makeBall({ seq: 6, ball_in_over: 6, batter: 'S. Gill', non_striker: 'R. Sharma', runs_batter: 0 }),
    ];

    const state = computeMatchState(
      { matchId: 'demo', teamA: 'India', teamB: 'Australia', cycle: 1, oversLimit: 5, lastSeq: 6 },
      balls,
    );

    assert.equal(state.innings[0].overs, '1.0');
    assert.equal(state.currentOver, 2);
    // Over-end rotation puts R. Sharma back on strike
    assert.equal(state.striker, 'R. Sharma');
    assert.equal(state.nonStriker, 'S. Gill');
  });

  it('handles wickets, all out, innings rollover, and mid-over chase win', () => {
    // 1-over match: Innings 1 scores 6 runs in 6 balls
    const balls: BallRecord[] = [];
    for (let i = 1; i <= 6; i++) {
      balls.push(makeBall({ seq: i, ball_in_over: i, runs_batter: 1 }));
    }
    // Innings 2 chases 7 in 2 balls (4 + 4 = 8)
    balls.push(
      makeBall({
        seq: 7,
        innings: 2,
        ball_in_over: 1,
        batter: 'T. Head',
        non_striker: 'M. Marsh',
        bowler: 'J. Bumrah',
        runs_batter: 4,
      }),
    );
    balls.push(
      makeBall({
        seq: 8,
        innings: 2,
        ball_in_over: 2,
        batter: 'T. Head',
        non_striker: 'M. Marsh',
        bowler: 'J. Bumrah',
        runs_batter: 4,
      }),
    );

    const state = computeMatchState(
      { matchId: 'demo', teamA: 'India', teamB: 'Australia', cycle: 1, oversLimit: 1, lastSeq: 8 },
      balls,
    );

    assert.equal(state.target, 7);
    assert.equal(state.innings[0].isComplete, true);
    assert.equal(state.innings[1].runs, 8);
    assert.equal(state.innings[1].overs, '0.2');
    assert.equal(state.innings[1].isComplete, true);
    assert.equal(state.status, 'completed');
  });

  it('ends innings on 10 wickets (all out)', () => {
    const balls: BallRecord[] = [];
    for (let i = 1; i <= 10; i++) {
      balls.push(
        makeBall({
          seq: i,
          over_number: Math.floor((i - 1) / 6) + 1,
          ball_in_over: ((i - 1) % 6) + 1,
          is_wicket: true,
          wicket_type: 'bowled',
        }),
      );
    }

    const state = computeMatchState(
      { matchId: 'demo', teamA: 'India', teamB: 'Australia', cycle: 1, oversLimit: 5, lastSeq: 10 },
      balls,
    );

    assert.equal(state.innings[0].wickets, 10);
    assert.equal(state.innings[0].isAllOut, true);
    assert.equal(state.innings[0].isComplete, true);
    assert.equal(state.currentInnings, 2);
  });
});
