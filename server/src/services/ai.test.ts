import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTemplateCommentary,
  hasOnlyAllowedNumbers,
} from './commentary.js';
import { classifyIntentByRules } from './ask.js';
import type { BallRecord } from '../engine/cricket.js';

const sampleBall: BallRecord = {
  match_id: 'demo',
  seq: 10,
  cycle: 1,
  innings: 1,
  over_number: 2,
  ball_in_over: 4,
  is_legal: true,
  batter: 'V. Kohli',
  non_striker: 'R. Sharma',
  bowler: 'P. Cummins',
  runs_batter: 4,
  runs_extras: 0,
  extra_type: null,
  is_wicket: false,
  wicket_type: null,
  player_out: null,
};

describe('AI commentary guardrails and Ask intent rules', () => {
  it('rejects LLM commentary containing numbers absent from the ball input', () => {
    const allowed = new Set([4, 0, 2, 4]);
    assert.equal(
      hasOnlyAllowedNumbers('FOUR! Crisp drive for 4 off ball 4.', allowed),
      true,
    );
    assert.equal(
      hasOnlyAllowedNumbers('Kohli reaches his 50 with a 4!', allowed),
      false,
    );
  });

  it('builds deterministic template commentary for boundaries and wickets', () => {
    assert.ok(buildTemplateCommentary(sampleBall).includes('FOUR!'));
    assert.ok(
      buildTemplateCommentary({
        ...sampleBall,
        runs_batter: 0,
        is_wicket: true,
        wicket_type: 'bowled',
      }).includes('WICKET!'),
    );
  });

  it('maps supported Ask questions and refuses out-of-scope questions', () => {
    assert.equal(classifyIntentByRules('Who is the top scorer?'), 'TOP_SCORER');
    assert.equal(classifyIntentByRules('What is the current score?'), 'SCORE');
    assert.equal(classifyIntentByRules('Who has the best bowling figures?'), 'BEST_BOWLER');
    assert.equal(classifyIntentByRules('What is the weather in Melbourne?'), 'UNSUPPORTED');
    assert.equal(classifyIntentByRules('How old is Virat Kohli?'), 'UNSUPPORTED');
  });
});
