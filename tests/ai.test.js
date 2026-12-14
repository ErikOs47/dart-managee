import { describe, it, expect } from 'vitest';
import { chooseTarget, DEFAULT_STYLE } from '../src/core/ai.js';
import { checkoutRoute } from '../src/core/checkout.js';

describe('KI-Zielwahl', () => {
  it('über 170 wird auf das Hauptziel gespielt (T20 bzw. T19)', () => {
    expect(chooseTarget(501, 3).label).toBe('T20');
    expect(chooseTarget(171, 3).label).toBe('T20');
    expect(chooseTarget(501, 3, { scoringTarget: 19 }).label).toBe('T19');
  });

  it('folgt dem Checkout-Weg, wenn einer in den verbleibenden Darts möglich ist', () => {
    expect(chooseTarget(170, 3, { aggression: 1 }).label).toBe('T20');
    expect(chooseTarget(40, 3).label).toBe('D20');
    expect(chooseTarget(40, 1).label).toBe('D20');
    expect(chooseTarget(100, 2).label).toBe('T20');
    expect(chooseTarget(50, 1).label).toBe('BULL');
    for (let r = 2; r <= 170; r++) for (let d = 1; d <= 3; d++) {
      const route = checkoutRoute(r, d);
      if (route && route.length === 1) expect(chooseTarget(r, d, { aggression: 1 }).label).toBe(route[0].label);
    }
  });

  it('vorsichtige Spieler lassen schwere Finishs (zwei Treble/Bull) liegen', () => {
    // 170 = T20 T20 Bull ist nur mit Aggression zu spielen; vorsichtig wird vorbereitet
    const careful = chooseTarget(167, 3, { aggression: 0.2 });
    const bold = chooseTarget(167, 3, { aggression: 0.9 });
    expect(bold.label).toBe('T20');       // T20 T19 Bull
    expect(careful.label).not.toBe('T20'); // vorsichtig: kein Alles-oder-nichts
    // 100 (T20 D20) ist nur ein Treble → wird auch vorsichtig gespielt
    expect(chooseTarget(100, 3, { aggression: 0.2 }).label).toBe('T20');
  });

  it('bereitet bei 1 Dart das Lieblingsdoppel vor (Rest 41 → 32 bzw. 40)', () => {
    expect(chooseTarget(41, 1, { favDouble: 16 }).label).toBe('S9'); // 41−9 = 32 = D16
    expect(chooseTarget(41, 1, { favDouble: 20 }).label).toBe('S1'); // 41−1 = 40 = D20
  });

  it('wählt nie ein Ziel, das sicher bei Rest 1 oder darunter landet (außer korrektem Finish)', () => {
    for (let r = 2; r <= 501; r++) for (let d = 1; d <= 3; d++) {
      for (const style of [DEFAULT_STYLE, { aggression: 0.1, favDouble: 20 }, { aggression: 1, favDouble: 8, scoringTarget: 19 }]) {
        const t = chooseTarget(r, d, style);
        const rest = r - t.score;
        const finishes = rest === 0 && t.isDouble;
        expect(rest >= 2 || finishes, `r=${r} d=${d} → ${t.label}`).toBe(true);
      }
    }
  });

  it('wirft bei 2 Resten im Setup (z. B. 3) auf S1 → Rest 2 statt zu bursten', () => {
    expect(chooseTarget(3, 1).label).toBe('S1');
  });
});
