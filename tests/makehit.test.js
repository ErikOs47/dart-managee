import { describe, it, expect } from 'vitest';
import { makeHit } from '../src/core/board.js';

describe('makeHit', () => {
  it('baut Treffer wie hitAt', () => {
    expect(makeHit(20, 3)).toMatchObject({ score: 60, label: 'T20', isDouble: false, multiplier: 3 });
    expect(makeHit(16, 2)).toMatchObject({ score: 32, label: 'D16', isDouble: true });
    expect(makeHit(5)).toMatchObject({ score: 5, label: 'S5' });
    expect(makeHit('bull')).toMatchObject({ score: 50, isDouble: true });
    expect(makeHit('outer', 3)).toMatchObject({ score: 25, isDouble: false });
    expect(makeHit('miss')).toMatchObject({ score: 0, label: 'MISS' });
  });
});
