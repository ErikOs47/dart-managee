import { describe, it, expect } from 'vitest';
import { isDecidingSet, setWon } from '../src/core/format.js';
import { simulateMatch } from '../src/core/sim.js';
import { Match } from '../src/core/match.js';
import { quickMatch } from '../src/core/quicksim.js';
import { createRng } from '../src/core/rng.js';
import { createTournament } from '../src/core/tournament.js';

const mk = (id, v) => ({ id, name: id, ratings: { scoring: v, doubles: v, checkout: v, consistency: v, mental: v, stamina: v }, style: { scoringTarget: 20, favDouble: 16, aggression: 0.6 }, formTrend: 0 });
const F = { setsToWin: 3, legsToWinSet: 3, twoClear: true };

describe('Satzregel mit zwei Legs Vorsprung im Entscheidungssatz', () => {
  it('Entscheidungssatz erkannt nur bei Satzgleichstand kurz vor dem Matchsieg', () => {
    expect(isDecidingSet([2, 2], F)).toBe(true);
    expect(isDecidingSet([2, 1], F)).toBe(false);
    expect(isDecidingSet([0, 0], { setsToWin: 1, legsToWinSet: 5 })).toBe(false);
  });
  it('setWon: normaler Satz first to 3; Entscheidungssatz braucht zwei Legs Abstand, Sudden Death bei 5:5', () => {
    expect(setWon(3, 2, F, false)).toBe(true);
    expect(setWon(3, 0, F, true)).toBe(true);
    expect(setWon(3, 1, F, true)).toBe(true);
    expect(setWon(3, 2, F, true)).toBe(false);
    expect(setWon(3, 3, F, true)).toBe(false);
    expect(setWon(4, 2, F, true)).toBe(true);
    expect(setWon(5, 4, F, true)).toBe(false);
    expect(setWon(5, 5, F, true)).toBe(false);
    expect(setWon(6, 5, F, true)).toBe(true); // Sudden Death
    expect(setWon(3, 2, { setsToWin: 3, legsToWinSet: 3 }, true)).toBe(true); // ohne Regel wie bisher
  });
});

describe('Match-Engine', () => {
  it('im Entscheidungssatz gewinnt nie jemand mit nur einem Leg Vorsprung vor dem Sudden Death', () => {
    let deciders = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const m = simulateMatch({ players: [mk('a', 60), mk('b', 60)], format: { setsToWin: 2, legsToWinSet: 2, twoClear: true }, seed, firstThrower: seed % 2 });
      const bySet = new Map();
      for (const r of m.legResults) { const c = bySet.get(r.set) ?? [0, 0]; c[r.winner]++; bySet.set(r.set, c); }
      const sets = [...bySet.values()];
      if (sets.length === 3) { // dritter Satz = Entscheidungssatz
        deciders++;
        const [x, y] = sets[2];
        expect(Math.abs(x - y) >= 2 || Math.max(x, y) === 5).toBe(true);
      }
    }
    expect(deciders).toBeGreaterThan(5);
  });
  it('Format übersteht Speichern/Laden', () => {
    const m = new Match({ players: [mk('a', 60), mk('b', 60)], format: F, seed: 3 });
    expect(Match.fromJSON(JSON.parse(JSON.stringify(m.toJSON()))).format).toEqual(F);
  });
  it('Druck: im Entscheidungssatz bei 2:2-Sätzen und 3:2-Legs ist der Matchgewinn noch nicht „ein Leg entfernt“', () => {
    const m = new Match({ players: [mk('a', 60), mk('b', 60)], format: F, seed: 3 });
    m.sets = [2, 2];
    m.legs = [2, 2];
    const withRule = m.pressureFor(0);
    m.format = { setsToWin: 3, legsToWinSet: 3 };
    expect(m.pressureFor(0)).toBeGreaterThanOrEqual(withRule);
  });
});

describe('Schnelles Modell und Turnier', () => {
  it('quickMatch: Entscheidungssätze enden mit Vorsprung 2 (oder Sudden Death)', () => {
    const rng = createRng(5);
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const r = quickMatch([mk('a', 70), mk('b', 68)], { setsToWin: 2, legsToWinSet: 2, twoClear: true }, rng, { firstThrower: i % 2 });
      if (r.sets[0] + r.sets[1] === 3) n++; // 2:1 = Entscheidungssatz gespielt
      expect(r.sets[0] === 2 || r.sets[1] === 2).toBe(true);
    }
    expect(n).toBeGreaterThan(50);
  });
  it('WM-Turnier reicht twoClear nur an Satzrunden weiter', () => {
    const ent = Array.from({ length: 16 }, (_, i) => `p${i}`);
    const t = createTournament({ id: 'w', name: 'WM', entrants: ent, legs: [3], sets: [7, 6, 5, 4, 4, 3], twoClear: true });
    expect(t.rounds[0].fmt.twoClear).toBe(true);
    const k = createTournament({ id: 'k', name: 'K', entrants: ent, legs: [10, 8], twoClear: true });
    expect(k.rounds[0].fmt.twoClear).toBeUndefined();
  });
});
