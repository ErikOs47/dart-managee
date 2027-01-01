import { describe, it, expect } from 'vitest';
import { finishPlan } from '../src/core/checkout.js';
import { makeHit } from '../src/core/board.js';

const L = (p) => p?.darts.map((d) => d.label).join(' ');

describe('Weg zum Finish', () => {
  it('nutzt nur die Darts, die noch übrig sind', () => {
    expect(L(finishPlan(170, 3))).toBe('T20 T20 BULL');
    expect(finishPlan(40, 1)).toMatchObject({ finish: true, leave: 0 });
    expect(finishPlan(100, 1).finish).toBe(false);
    for (let r = 2; r <= 170; r++) for (const n of [1, 2, 3]) {
      const p = finishPlan(r, n);
      if (!p) continue;
      expect(p.darts.length).toBeLessThanOrEqual(n);
      expect(r - p.darts.reduce((a, d) => a + d.score, 0)).toBe(p.leave);
      if (p.finish) expect(p.darts.at(-1).isDouble).toBe(true); else expect(p.leave).toBeGreaterThanOrEqual(2);
    }
  });
  it('endet auf gewohnten Doppeln', () => {
    expect(L(finishPlan(121, 3))).toBe('T20 T15 D8');
    expect(L(finishPlan(132, 3))).toBe('T20 T20 D6');
    expect(L(finishPlan(100, 3))).toBe('T20 D20');
  });
  it('rechnet nach einem anderen Dart neu', () => {
    expect(L(finishPlan(121, 3))).not.toBe(L(finishPlan(121 - 20, 2)));
    expect(finishPlan(101, 2)).toMatchObject({ finish: true });
  });
  it('stellt ein Doppel, wenn das Finish weg ist', () => {
    expect(finishPlan(52, 1)).toMatchObject({ finish: false, leave: 32 });
    expect(finishPlan(60, 1)).toMatchObject({ finish: false, leave: 40 });
  });
  it('bleibt auf dem Weg, solange die Darts passen', () => {
    for (let r = 2; r <= 170; r++) {
      const p = finishPlan(r, 3);
      if (!p?.finish || p.darts.length < 2) continue;
      expect(L(finishPlan(r - p.darts[0].score, 2))).toBe(L({ darts: p.darts.slice(1) }));
    }
  });
  it('spricht dieselben Feldnamen wie die Eingabe', () => {
    expect([makeHit(20, 3), makeHit(5, 1), makeHit(8, 2), makeHit('outer'), makeHit('bull')].map((h) => h.label)).toEqual(['T20', 'S5', 'D8', '25', 'BULL']);
  });
  it('kein Weg über 170 oder bei Rest 1', () => { expect([finishPlan(171, 3), finishPlan(1, 3)]).toEqual([null, null]); });
});
