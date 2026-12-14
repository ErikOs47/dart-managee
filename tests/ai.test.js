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

import { routeKnown, knownShare } from '../src/core/checkout.js';
import { OPPONENTS, START_LEVELS } from '../src/core/opponents.js';
import { Match, FORMATS } from '../src/core/match.js';
import { chooseAim } from '../src/core/ai.js';

describe('Checkout-Wissen', () => {
  const all = Array.from({ length: 169 }, (_, i) => i + 2).filter((r) => ![159, 162, 163, 165, 166, 168, 169].includes(r));
  it('Wissen 100 kennt alle möglichen Finishs; ohne Angabe gilt 100', () => {
    for (const r of all) expect(routeKnown(r, 100)).toBe(true);
    expect(routeKnown(167)).toBe(true);
    expect(routeKnown(169, 100)).toBe(false); // gar kein Finish
  });
  it('direkte Doppel kennt jeder, auch bei Wissen 0', () => {
    for (const r of [2, 4, 16, 32, 40, 50]) expect(routeKnown(r, 0)).toBe(true);
  });
  it('mehr Wissen = Obermenge: bekannte Finishs bleiben bekannt', () => {
    for (let k = 0; k < 100; k += 10) for (const r of all) if (routeKnown(r, k)) expect(routeKnown(r, k + 10)).toBe(true);
  });
  it('Menge wächst mit dem Wissen und deckt ~25 % + 85 % ab', () => {
    const n = (k) => all.filter((r) => routeKnown(r, k)).length;
    expect(n(0)).toBeLessThan(n(50));
    expect(n(50)).toBeLessThan(n(100));
    expect(n(100)).toBe(all.length);
    expect(n(0) / all.length).toBeGreaterThan(0.2);
    expect(n(0) / all.length).toBeLessThan(0.4);
    expect(knownShare(0)).toBe(0.25);
    expect(knownShare(100)).toBe(1);
  });
  it('schwere Finishs (170 = T20 T20 Bull) sind bei wenig Wissen unbekannt, leichte bekannt', () => {
    expect(routeKnown(170, 20)).toBe(false);
    expect(routeKnown(167, 20)).toBe(false);
    expect(routeKnown(60, 20)).toBe(true);
  });
  it('wer den Weg nicht kennt, spielt ihn nicht – er bereitet auf einen bekannten Rest vor', () => {
    const rest = 167; // nur mit T20 T19 Bull
    expect(chooseTarget(rest, 3, { aggression: 1, checkout: 100 }).label).toBe('T20');
    const t = chooseTarget(rest, 3, { aggression: 1, checkout: 0 });
    // Ziel darf nicht der Weg zum unbekannten Rest sein, wenn der Rest danach unbekannt bleibt
    const after = rest - t.score;
    expect(after < 2 || routeKnown(after, 0) || !checkoutRoute(after, 2)).toBe(true);
  });
  it('mit Wissen 0 wählt die KI für jeden Rest ein Ziel ohne Bust-Garantie', () => {
    for (let r = 2; r <= 501; r++) for (let d = 1; d <= 3; d++) {
      const spec = chooseTarget(r, d, { aggression: 1, checkout: 0 });
      expect(spec).toBeTruthy();
      if (!(spec.isDouble && spec.score === r)) expect(r - spec.score).toBeGreaterThanOrEqual(2);
    }
  });
  it('chooseAim nutzt ratings.checkout des Spielers', () => {
    const mk = (checkout) => new Match({
      players: [{ id: 'a', name: 'A', ratings: { scoring: 80, doubles: 80, consistency: 80, mental: 80, stamina: 80, checkout }, style: { aggression: 1 } }, { ...OPPONENTS[1] }],
      format: FORMATS[Object.keys(FORMATS)[0]], seed: 1, startScore: 62,
    });
    expect(chooseAim(mk(100), 0).spec.label).toBe('T20'); // 62 = T20 D1 ist bekannt
    expect(chooseAim(mk(0), 0).spec.label).toBe('T10'); // unbekannt → Vorbereitung auf ein bekanntes Doppel (62 − 30 = 32)
  });
  it('alle Gegner und Startniveaus haben Checkout-Werte', () => {
    for (const o of OPPONENTS) expect(o.ratings.checkout).toBeGreaterThan(0);
    for (const l of START_LEVELS) expect(l.ratings.checkout).toBeGreaterThan(0);
  });
});
