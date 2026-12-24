import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePredictionPoints,
  getBucketForRuns,
} from './predictions.js';

describe('prediction scoring rules', () => {
  it('maps over runs (including extras) to the correct bucket', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
    assert.equal(getBucketForRuns(24), '11+');
  });

  it('awards +10 for exact, +3 for adjacent, and 0 for opposite', () => {
    assert.equal(calculatePredictionPoints('0-5', '0-5'), 10);
    assert.equal(calculatePredictionPoints('0-5', '6-10'), 3);
    assert.equal(calculatePredictionPoints('0-5', '11+'), 0);

    assert.equal(calculatePredictionPoints('6-10', '6-10'), 10);
    assert.equal(calculatePredictionPoints('6-10', '0-5'), 3);
    assert.equal(calculatePredictionPoints('6-10', '11+'), 3);

    assert.equal(calculatePredictionPoints('11+', '11+'), 10);
    assert.equal(calculatePredictionPoints('11+', '6-10'), 3);
    assert.equal(calculatePredictionPoints('11+', '0-5'), 0);
  });
});
