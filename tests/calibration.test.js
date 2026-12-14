import { describe, it, expect } from 'vitest';
import { Match } from '../src/core/match.js';
import { autoPlay } from '../src/core/sim.js';

const prof = (r) => ({ id: String(r), name: String(r), ratings: { scoring: r, doubles: r, consistency: 70, mental: 70, stamina: 70 } });

function measure(r, n = 80) {
  let darts = 0, points = 0, att = 0, hit = 0;
  for (let seed = 1; seed <= n; seed++) {
    const m = new Match({ players: [prof(r), prof(r)], format: { setsToWin: 1, legsToWinSet: 3 }, seed });
    autoPlay(m);
    for (const s of m.stats) { darts += s.darts; points += s.points; att += s.doubleAttempts; hit += s.doubleHits; }
  }
  return { avg: (points / darts) * 3, dbl: hit / att };
}

describe('Kalibrierung: Fähigkeit ↔ 3-Dart-Average (Realismusband)', () => {
  const r = Object.fromEntries([20, 40, 60, 80, 95].map((x) => [x, measure(x)]));

  it('Average liegt in realistischen Bändern', () => {
    expect(r[20].avg).toBeGreaterThan(26); expect(r[20].avg).toBeLessThan(36);   // Anfänger
    expect(r[40].avg).toBeGreaterThan(38); expect(r[40].avg).toBeLessThan(48);   // Kneipenspieler
    expect(r[60].avg).toBeGreaterThan(55); expect(r[60].avg).toBeLessThan(66);   // Liga
    expect(r[80].avg).toBeGreaterThan(75); expect(r[80].avg).toBeLessThan(86);   // Semiprofi/Tourkarte
    expect(r[95].avg).toBeGreaterThan(91); expect(r[95].avg).toBeLessThan(101);  // Weltspitze
  });

  it('Average und Doppelquote steigen mit der Fähigkeit', () => {
    const keys = [20, 40, 60, 80, 95];
    for (let i = 1; i < keys.length; i++) {
      expect(r[keys[i]].avg).toBeGreaterThan(r[keys[i - 1]].avg);
      expect(r[keys[i]].dbl).toBeGreaterThan(r[keys[i - 1]].dbl);
    }
  });

  it('Doppelquote der Spitze ist ~35–45 %, die von Anfängern unter 10 %', () => {
    expect(r[95].dbl).toBeGreaterThan(0.33); expect(r[95].dbl).toBeLessThan(0.46);
    expect(r[20].dbl).toBeLessThan(0.10);
  });

  it('der klar bessere Spieler gewinnt die Mehrzahl der Matches, der gleich starke ~50 %', () => {
    const wins = (ra, rb, n = 120) => {
      let w = 0;
      for (let seed = 1; seed <= n; seed++) {
        const m = new Match({ players: [prof(ra), prof(rb)], format: { setsToWin: 2, legsToWinSet: 3 }, seed, firstThrower: seed % 2 });
        autoPlay(m); if (m.winner === 0) w++;
      }
      return w / n;
    };
    expect(wins(85, 60)).toBeGreaterThan(0.9);
    const even = wins(70, 70);
    expect(even).toBeGreaterThan(0.38); expect(even).toBeLessThan(0.62);
  });
});
