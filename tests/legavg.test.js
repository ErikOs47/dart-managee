import { describe, it, expect } from 'vitest';
import { RealMatch } from '../src/core/reallife.js';
import { legAverage } from '../src/core/stats.js';
import { makeHit } from '../src/core/board.js';

const r = { scoring: 50, doubles: 50, consistency: 50, mental: 50, stamina: 50 };
const solo = () => new RealMatch({ players: [{ id: 'a', name: 'A', ratings: r }, { id: 'b', name: 'B', ratings: r }], format: { setsToWin: 1, legsToWinSet: 2 }, seed: 1, solo: true });

describe('Average im Leg', () => {
  it('zählt nur das Leg, den Spieler und abgeschlossene Aufnahmen', () => {
    const m = solo();
    expect(legAverage(m.turns, 0, 0)).toBeNull();
    m.enterVisit(60); expect(legAverage(m.turns, 0, 0)).toBe(60);
    m.enterVisit(100); expect(legAverage(m.turns, 0, 0)).toBe(80);
    m.enterDart(makeHit(20, 3)); expect(legAverage(m.turns, 0, 0)).toBe(80);
    expect(legAverage(m.turns, 1, 0)).toBeNull();
  });
  it('rechnet beim Finish mit den wirklich geworfenen Darts und beginnt im nächsten Leg neu', () => {
    const m = solo();
    m.enterVisit(180); m.enterVisit(180); m.enterVisit(101); m.enterVisit(40, { darts: 1 });
    expect(legAverage(m.turns, 0, 0)).toBeCloseTo((501 / 10) * 3, 5);
    expect(m.legNumber).toBe(1);
    expect(legAverage(m.turns, 0, m.legNumber)).toBeNull();
  });
  it('Bust zählt als Aufnahme ohne Punkte', () => {
    const m = solo();
    m.enterVisit(180); m.enterVisit(180); m.enterVisit(180);
    expect(legAverage(m.turns, 0, 0)).toBe(120);
  });
});
