import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInningsHighlights,
  buildTemplateCommentary,
  hasOnlyAllowedNumbers,
} from './commentary.js';
import { classifyIntentByRules, findPlayers } from './ask.js';
import { generateText, resetLlmCooldowns } from './llm.js';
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
    assert.equal(classifyIntentByRules('What is the required run rate?'), 'UNSUPPORTED');
    assert.equal(classifyIntentByRules('What was the first innings score?'), 'UNSUPPORTED');
    assert.equal(classifyIntentByRules('How many sixes did Kohli hit?'), 'UNSUPPORTED');
  });

  it('matches unique and ambiguous player surnames', () => {
    assert.deepEqual(findPlayers('How many runs did Sharma score?'), ['R. Sharma']);
    assert.deepEqual(findPlayers('How many runs did Yadav score?'), ['S. Yadav', 'K. Yadav']);
  });

  it('pauses LLM provider for 10m after a 429 quota error without leaking keys', async () => {
    const origFetch = globalThis.fetch;
    const origKey = process.env.GEMINI_API_KEY;
    const origGroq = process.env.GROQ_API_KEY;
    let calls = 0;

    resetLlmCooldowns();
    process.env.GEMINI_API_KEY = 'secret-test-key';
    delete process.env.GROQ_API_KEY;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response('quota exceeded', { status: 429 });
    }) as typeof fetch;

    try {
      const first = await generateText({ systemPrompt: 's', userPrompt: 'u' });
      const second = await generateText({ systemPrompt: 's', userPrompt: 'u' });
      assert.equal(first, null);
      assert.equal(second, null);
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = origFetch;
      if (origKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = origKey;
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
      resetLlmCooldowns();
    }
  });

  it('rejects innings summary LLM output with unknown numbers and falls back to template', async () => {
    const origFetch = globalThis.fetch;
    const origKey = process.env.GEMINI_API_KEY;
    const origGroq = process.env.GROQ_API_KEY;

    resetLlmCooldowns();
    process.env.GEMINI_API_KEY = 'secret-test-key';
    delete process.env.GROQ_API_KEY;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify([
                      'India posted 68/5 in 5.0 overs.',
                      'Sharma hit 32 at a 215 strike rate.',
                      'Cummins took 1/10.',
                    ]),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      )) as typeof fetch;

    try {
      const highlights = await buildInningsHighlights({
        innings: 1,
        battingTeam: 'India',
        totals: { runs: 68, wickets: 5, legal_balls: 30, extras: 8 },
        topBatter: { batter: 'R. Sharma', runs: 32, balls: 15 },
        topBowler: { bowler: 'P. Cummins', wickets: 1, runs_conceded: 10 },
      });
      assert.equal(highlights.length, 3);
      assert.ok(highlights[0].includes('68/5'));
      assert.ok(!highlights.some((h) => h.includes('215')));
    } finally {
      globalThis.fetch = origFetch;
      if (origKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = origKey;
      if (origGroq !== undefined) process.env.GROQ_API_KEY = origGroq;
      resetLlmCooldowns();
    }
  });
});
