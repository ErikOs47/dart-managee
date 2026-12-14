import { describe, it, expect } from 'vitest';
import { checkoutRoute, canCheckout } from '../src/core/checkout.js';

const labels = (r, n = 3) => checkoutRoute(r, n)?.map((s) => s.label).join(' ') ?? null;

describe('Checkout-Wege', () => {
  it('bekannte Standard-Finishs', () => {
    expect(labels(170)).toBe('T20 T20 BULL');
    expect(labels(167)).toBe('T20 T19 BULL');
    expect(labels(164)).toBe('T20 T18 BULL');
    expect(labels(161)).toBe('T20 T17 BULL');
    expect(labels(160)).toBe('T20 T20 D20');
    expect(labels(100)).toBe('T20 D20');
    expect(labels(40)).toBe('D20');
    expect(labels(50)).toBe('BULL');
    expect(labels(32)).toBe('D16');
    expect(labels(2)).toBe('D1');
  });

  it('die sieben unmöglichen Finishs bis 170 mit drei Darts', () => {
    const impossible = [];
    for (let r = 2; r <= 170; r++) if (!canCheckout(r, 3)) impossible.push(r);
    expect(impossible).toEqual([159, 162, 163, 165, 166, 168, 169]);
    expect(canCheckout(171)).toBe(false);
    expect(canCheckout(1)).toBe(false);
    expect(canCheckout(0)).toBe(false);
  });

  it('jeder Weg summiert exakt auf den Rest und endet auf Doppel/Bull', () => {
    for (let r = 2; r <= 170; r++) {
      const route = checkoutRoute(r, 3);
      if (!route) continue;
      expect(route.reduce((a, s) => a + s.score, 0), String(r)).toBe(r);
      expect(route.at(-1).isDouble, String(r)).toBe(true);
      expect(route.length).toBeLessThanOrEqual(3);
    }
  });

  it('Dartlimit: Ein Dart nur Doppel ≤ 40 und Bull, zwei Darts bis 110', () => {
    for (let r = 2; r <= 170; r++) {
      expect(canCheckout(r, 1), `1 Dart ${r}`).toBe((r % 2 === 0 && r <= 40) || r === 50);
    }
    expect(canCheckout(110, 2)).toBe(true); // T20 + Bull
    expect(canCheckout(111, 2)).toBe(false);
    expect(labels(110, 2)).toBe('T20 BULL');
  });

  it('wählt immer den Weg mit den wenigsten Darts', () => {
    expect(checkoutRoute(40, 3)).toHaveLength(1);
    expect(checkoutRoute(60, 3)).toHaveLength(2);
  });
});
