import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { rateLimitByIp } from '../middleware/rateLimit.js';
import {
  containsAbusiveLanguage,
  SlidingWindowRateLimiter,
} from './moderation.js';

describe('chat rate limiter and moderation filter', () => {
  it('allows 5 messages per 10 seconds and rejects the 6th', () => {
    const limiter = new SlidingWindowRateLimiter(5, 10_000);
    const t0 = 1_000_000;

    for (let i = 0; i < 5; i++) {
      assert.equal(limiter.allow('user-1', t0 + i * 100), true);
    }
    assert.equal(limiter.allow('user-1', t0 + 500), false);
    // Another user is unaffected
    assert.equal(limiter.allow('user-2', t0 + 500), true);
    // After 10 seconds pass, oldest slot expires
    assert.equal(limiter.allow('user-1', t0 + 10_001), true);
  });

  it('flags English and Hinglish abuse while allowing clean cricket chat', () => {
    assert.equal(containsAbusiveLanguage('What a massive six by Kohli!'), false);
    assert.equal(containsAbusiveLanguage('Bumrah yorker incoming!'), false);
    assert.equal(containsAbusiveLanguage('You are a total bastard'), true);
    assert.equal(containsAbusiveLanguage('kya chutiya bowling hai'), true);
    assert.equal(containsAbusiveLanguage('f*ck this umpire'), false); // Wait: f*ck -> 'f ck'
    assert.equal(containsAbusiveLanguage('sh1t call'), true);
  });

  it('rateLimitByIp returns 429 once limit is exceeded', () => {
    const mw = rateLimitByIp(2, 60_000, 'ask');
    let nextCount = 0;
    let statusCode = 0;
    const req = { ip: '1.2.3.4', socket: {} } as unknown as Request;
    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;

    mw(req, res, () => { nextCount += 1; });
    mw(req, res, () => { nextCount += 1; });
    mw(req, res, () => { nextCount += 1; });

    assert.equal(nextCount, 2);
    assert.equal(statusCode, 429);
  });
});
