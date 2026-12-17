import { describe, it, expect } from 'vitest';
import { createRng } from '../src/core/rng.js';
import { Match } from '../src/core/match.js';
import { autoPlay } from '../src/core/sim.js';
import { quickMatch, legWinProb, matchWinProb, strengthDiff } from '../src/core/quicksim.js';

const P = (o) => ({ id: 'x', name: 'x', ratings: { scoring: 60, doubles: 60, consistency: 70, mental: 70, stamina: 70, checkout: 100, ...o } });
const LEGS7 = { setsToWin: 1, legsToWinSet: 7 };

function fullWinRate(a, b, format, n) {
  let w = 0;
  let legs = 0;
  for (let s = 1; s <= n; s++) {
    const m = new Match({ players: [a, b], format, seed: s * 7919, firstThrower: s % 2 });
    autoPlay(m);
    if (m.winner === 0) w++;
    legs += m.legResults.length;
  }
  return { win: w / n, legs: legs / n };
}
function quickWinRate(a, b, format, n) {
  const rng = createRng(99);
  let w = 0;
  let legs = 0;
  for (let i = 0; i < n; i++) {
    const r = quickMatch([a, b], format, rng, { firstThrower: i % 2 });
    if (r.winner === 0) w++;
    legs += r.legsPlayed;
  }
  return { win: w / n, legs: legs / n };
}

describe('Quicksim: Regeln', () => {
  it('gleich starke Spieler: ~50 %, gespiegelt: Summe 1 bei gleichem Anwurf-Wechsel', () => {
    expect(matchWinProb([P({}), P({})], LEGS7, { n: 6000 })).toBeGreaterThan(0.46);
    expect(matchWinProb([P({}), P({})], LEGS7, { n: 6000 })).toBeLessThan(0.54);
    const a = P({ scoring: 70 });
    const b = P({});
    expect(legWinProb(a, b, true) + legWinProb(b, a, false)).toBeCloseTo(1, 10);
    expect(strengthDiff(a, b)).toBeCloseTo(-strengthDiff(b, a), 12);
  });
  it('Anwurfvorteil: Starter gewinnt das Leg öfter', () => {
    expect(legWinProb(P({}), P({}), true)).toBeGreaterThan(0.5);
    expect(legWinProb(P({}), P({}), false)).toBeLessThan(0.5);
    expect(legWinProb(P({}), P({}), true) + legWinProb(P({}), P({}), false)).toBeCloseTo(1, 10);
  });
  it('Match endet korrekt: Sieger hat die nötigen Legs/Sätze, Legs addieren sich', () => {
    const rng = createRng(5);
    for (const f of [{ setsToWin: 1, legsToWinSet: 3 }, { setsToWin: 3, legsToWinSet: 3 }, { setsToWin: 2, legsToWinSet: 5 }]) {
      for (let i = 0; i < 200; i++) {
        const r = quickMatch([P({ scoring: 50 + (i % 40) }), P({})], f, rng, { firstThrower: i % 2 });
        expect(r.sets[r.winner]).toBe(f.setsToWin);
        expect(r.sets[1 - r.winner]).toBeLessThan(f.setsToWin);
        expect(r.legs[r.winner]).toBe(f.legsToWinSet);
        expect(r.legsPlayed).toBe(r.legsTotal[0] + r.legsTotal[1]);
        expect(r.legsPlayed).toBeGreaterThanOrEqual(f.setsToWin * f.legsToWinSet);
      }
    }
  });
  it('deterministisch bei gleichem Seed; monoton in der Stärke', () => {
    expect(quickMatch([P({}), P({})], LEGS7, createRng(3))).toEqual(quickMatch([P({}), P({})], LEGS7, createRng(3)));
    let prev = 0;
    for (const s of [40, 55, 70, 85]) { const p = matchWinProb([P({ scoring: s, doubles: s }), P({})], LEGS7, { n: 1500 }); expect(p).toBeGreaterThan(prev); prev = p; }
  });
});

describe('Quicksim ↔ volle Wurfsimulation (Abweichung)', () => {
  const cases = [
    ['gleich 60', P({}), P({})],
    ['70 gegen 60', P({ scoring: 70, doubles: 70 }), P({})],
    ['80 gegen 60', P({ scoring: 80, doubles: 80 }), P({})],
    ['90 gegen 80', P({ scoring: 90, doubles: 90 }), P({ scoring: 80, doubles: 80 })],
    ['40 gegen 30', P({ scoring: 40, doubles: 40 }), P({ scoring: 30, doubles: 30 })],
    ['Scoring-Typ gegen Doppel-Typ', P({ scoring: 85, doubles: 45 }), P({ scoring: 65, doubles: 85 })],
    ['Profi gegen Amateur', P({ scoring: 85, doubles: 80 }), P({ scoring: 45, doubles: 40 })],
  ];
  for (const [name, a, b] of cases) {
    it(`${name}: Match-Sieg und Matchlänge im Toleranzband`, () => {
      const n = 600;
      const full = fullWinRate(a, b, LEGS7, n);
      const quick = quickWinRate(a, b, LEGS7, 6000);
      expect(Math.abs(quick.win - full.win)).toBeLessThan(0.055); // Stichprobenfehler der vollen Sim (n=600): ~0,02
      expect(Math.abs(quick.legs - full.legs) / full.legs).toBeLessThan(0.045);
    });
  }
  it('Satzformat (Best of 5 Sätze zu 3 Legs) stimmt ebenfalls', () => {
    const f = { setsToWin: 3, legsToWinSet: 3 };
    const a = P({ scoring: 75, doubles: 75 });
    const full = fullWinRate(a, P({}), f, 400);
    const quick = quickWinRate(a, P({}), f, 6000);
    expect(Math.abs(quick.win - full.win)).toBeLessThan(0.07);
  });
  it('Einordnung: der klar Bessere gewinnt > 90 %, gleich stark ≈ 50 % (wie im Konzept)', () => {
    expect(matchWinProb([P({ scoring: 90, doubles: 85 }), P({ scoring: 55, doubles: 50 })], LEGS7)).toBeGreaterThan(0.9);
  });
});

describe('Persönliche Abweichungen (Druck, Verschleiß, Frische)', () => {
  const R = (stamina = 70) => ({ scoring: 70, doubles: 70, consistency: 70, mental: 70, stamina, checkout: 70 });
  const style = { scoringTarget: 20, favDouble: 16, aggression: 0.6 };
  const mk = (o, ratings) => ({ id: 'x', name: 'x', ratings, style, formTrend: 0, ...o });
  it('Big-Match-Spieler schlägt Nervösen gleicher Stärke, in der Größenordnung der vollen Simulation (±6 Punkte)', () => {
    const a = mk({ pressureFactor: 0.7 }, R());
    const b = mk({ pressureFactor: 1.4 }, R());
    const fmt = { setsToWin: 1, legsToWinSet: 5 };
    const full = fullWinRate(a, b, fmt, 600).win;
    const quick = quickWinRate(a, b, fmt, 6000).win;
    expect(quick).toBeGreaterThan(0.51);
    expect(Math.abs(quick - full)).toBeLessThan(0.06);
  });
  it('geringer Verschleiß ist bei langen Matches mit schwacher Ausdauer ein Vorteil, nahe an der vollen Simulation', () => {
    const a = mk({ wear: 0.8 }, R(40));
    const b = mk({ wear: 1.3 }, R(40));
    const fmt = { setsToWin: 1, legsToWinSet: 10 };
    const full = fullWinRate(a, b, fmt, 600).win;
    const quick = quickWinRate(a, b, fmt, 6000).win;
    expect(quick).toBeGreaterThan(0.52);
    expect(Math.abs(quick - full)).toBeLessThan(0.06);
  });
  it('ohne Abweichungen (Faktor 1, frisch) ändert sich nichts: Kalibrierung bleibt', () => {
    const a = mk({}, R());
    const b = mk({}, { ...R(), scoring: 66 });
    const p = quickWinRate(a, b, { setsToWin: 1, legsToWinSet: 5 }, 8000).win;
    const sym = quickWinRate(b, a, { setsToWin: 1, legsToWinSet: 5 }, 8000).win;
    expect(p + sym).toBeGreaterThan(0.97);
    expect(p + sym).toBeLessThan(1.03);
  });
  it('Erschöpfung zählt: ein müder Spieler (Frische 40) verliert gegen einen frischen gleicher Stärke', () => {
    const fresh = mk({ fatigue: 0 }, R());
    const tired = mk({ fatigue: 60 }, R());
    expect(quickWinRate(fresh, tired, { setsToWin: 1, legsToWinSet: 5 }, 6000).win).toBeGreaterThan(0.6);
  });
});
