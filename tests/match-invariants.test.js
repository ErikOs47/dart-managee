import { describe, it, expect } from 'vitest';
import { Match, FORMATS } from '../src/core/match.js';
import { autoPlay } from '../src/core/sim.js';

const ratings = (r, d = r, c = 60, m = 60, s = 60) => ({ scoring: r, doubles: d, consistency: c, mental: m, stamina: s });

describe('Invarianten über viele simulierte Matches', () => {
  it('Reste, Punkte, Legs und Sätze bleiben in jedem Match konsistent', () => {
    const levels = [15, 35, 55, 75, 95];
    for (let seed = 1; seed <= 60; seed++) {
      const ra = levels[seed % 5], rb = levels[(seed * 3) % 5];
      const fmt = Object.values(FORMATS)[seed % 4];
      const m = new Match({
        players: [{ id: 'a', name: 'A', ratings: ratings(ra) }, { id: 'b', name: 'B', ratings: ratings(rb, rb - 10) }],
        format: fmt, seed, firstThrower: seed % 2,
      });
      autoPlay(m);
      expect(m.finished, `Seed ${seed}`).toBe(true);

      // Je Leg: Startwert minus Punkte der Aufnahmen = Rest; Gewinner endet auf 0 mit Doppel
      const byLeg = new Map();
      for (const t of m.turns) {
        const k = `${t.legNumber}:${t.player}`;
        byLeg.set(k, (byLeg.get(k) ?? 501) - t.score);
        expect(t.darts.length, `Seed ${seed}`).toBeGreaterThanOrEqual(1);
        expect(t.darts.length).toBeLessThanOrEqual(3);
        if (t.bust) expect(t.score).toBe(0);
        if (t.checkout) {
          expect(t.darts.at(-1).hit.isDouble).toBe(true);
          expect(t.darts.at(-1).after).toBe(0);
        } else {
          expect(t.darts.length === 3 || t.bust).toBe(true);
        }
        for (const d of t.darts) { expect(d.after).toBeGreaterThanOrEqual(0); expect(d.after).not.toBe(1); }
      }
      for (const [k, rest] of byLeg) {
        const legNo = Number(k.split(':')[0]);
        const res = m.legResults.find((l) => l.legNumber === legNo);
        const player = Number(k.split(':')[1]);
        expect(rest >= 0 && rest !== 1, `Seed ${seed} ${k}`).toBe(true);
        if (res.winner === player) expect(rest).toBe(0); else expect(rest).toBeGreaterThan(1);
      }

      // Aufnahmen wechseln sich ab; Legs/Sätze stimmen mit den Ergebnissen überein
      for (let i = 1; i < m.turns.length; i++) {
        const a = m.turns[i - 1], b = m.turns[i];
        if (a.legNumber === b.legNumber) expect(b.player).toBe(1 - a.player);
      }
      const wonSets = [0, 0], wonLegs = [0, 0];
      let setNo = 0;
      for (const l of m.legResults) {
        wonLegs[l.winner]++;
        if (wonLegs[l.winner] === fmt.legsToWinSet) { wonSets[l.winner]++; wonLegs[0] = wonLegs[1] = 0; setNo++; }
      }
      expect(wonSets).toEqual(m.sets);
      expect(Math.max(...m.sets)).toBe(fmt.setsToWin);
      expect(m.sets[m.winner]).toBe(fmt.setsToWin);
      expect(m.stats.reduce((a, s) => a + s.legsWon, 0)).toBe(m.legResults.length);
      void setNo;
    }
  });
});

describe('Druck und Müdigkeit', () => {
  const mk = () => new Match({
    players: [{ id: 'a', name: 'A', ratings: ratings(70, 70, 60, 50, 20), energy: 60 }, { id: 'b', name: 'B', ratings: ratings(70) }],
    format: { setsToWin: 1, legsToWinSet: 3 }, seed: 2,
  });

  it('am Anfang des Legs kaum Druck, mit Finish-Chance deutlich mehr', () => {
    const m = mk();
    const start = m.pressureFor(0);
    expect(start).toBeLessThan(0.05);
    m.remaining[0] = 40;
    expect(m.pressureFor(0)).toBeGreaterThan(start + 0.2);
  });

  it('Matchdart erzeugt mehr Druck als ein normales Finish; entscheidendes Leg am meisten', () => {
    const m = mk();
    m.remaining[0] = 40; m.remaining[1] = 501;
    const normal = m.pressureFor(0);
    m.legs = [2, 0]; // A kann das Match gewinnen
    const matchDart = m.pressureFor(0);
    expect(matchDart).toBeGreaterThan(normal);
    m.legs = [2, 2];
    expect(m.pressureFor(0)).toBeGreaterThan(matchDart);
    expect(m.pressureFor(0)).toBeLessThanOrEqual(1);
  });

  it('Müdigkeit steigt mit Legs bei geringer Ausdauer und sinkender Frische', () => {
    const m = mk();
    const f0 = m.fatigueFor(0);
    expect(f0).toBeCloseTo((100 - 60) * 0.12);
    m.legNumber = 10;
    expect(m.fatigueFor(0)).toBeGreaterThan(f0);
    expect(m.fatigueFor(1)).toBeLessThan(m.fatigueFor(0)); // B hat Ausdauer 60, volle Energie
    m.legNumber = 100;
    expect(m.fatigueFor(0)).toBeLessThanOrEqual(12 + 40 * 0.12 + 1e-9); // gedeckelt
  });
});
