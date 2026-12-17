import { describe, it, expect } from 'vitest';
import {
  RealMatch, createReal, createRealCareer, estimate, practiceSession, matchSession, addSession, applyReal, advanceRealWeek, scaleFormat,
  ratingFromAverage, ratingFromDoubles, humanStats, AVG_TABLE, DBL_TABLE, needsTest, finishTest, GHOST, TEST_LEGS,
} from '../src/core/reallife.js';
import { OPPONENTS } from '../src/core/opponents.js';
import { hitAt } from '../src/core/board.js';

const me = { id: 'me', name: 'Du', ratings: { scoring: 50, doubles: 50, consistency: 50, mental: 50, stamina: 50 } };
const mk = (format = { setsToWin: 1, legsToWinSet: 2 }, first = 0, seed = 7) => new RealMatch({ players: [me, OPPONENTS[1]], format, seed, firstThrower: first });

describe('Kalibrierung', () => {
  it('Average und Doppelquote bilden monoton auf Attribute ab', () => {
    expect(ratingFromAverage(47)).toBeCloseTo(45, 0);
    expect(ratingFromAverage(95)).toBeCloseTo(95, 0);
    expect(ratingFromAverage(20)).toBeLessThan(15);
    expect(ratingFromAverage(120)).toBe(100);
    expect(ratingFromDoubles(0.156)).toBeCloseTo(55, 0);
    for (let i = 1; i < AVG_TABLE.length; i++) {
      expect(ratingFromAverage(AVG_TABLE[i][0] + 0.1)).toBeGreaterThan(ratingFromAverage(AVG_TABLE[i - 1][0]));
      expect(ratingFromDoubles(DBL_TABLE[i][0] + 0.001)).toBeGreaterThan(ratingFromDoubles(DBL_TABLE[i - 1][0]));
    }
  });
});

describe('Schätzung aus echten Würfen', () => {
  it('ohne Daten gilt die Selbsteinschätzung', () => {
    const e = estimate(createReal({ avg: 47, dbl: 0.11 }), 0);
    expect(e.avg).toBeCloseTo(47, 5);
    expect(e.scoring).toBeCloseTo(45, 0);
  });
  it('viele Würfe überstimmen die Selbsteinschätzung, wenige kaum', () => {
    let r = createReal({ avg: 47, dbl: 0.11 });
    r = addSession(r, practiceSession(0, { darts: 30, points: 700, tries: 6, hits: 1 })); // Average 70, aber nur 30 Darts
    expect(estimate(r, 0).avg).toBeLessThan(52);
    r = addSession(r, practiceSession(0, { darts: 3000, points: 70000, tries: 300, hits: 90 }));
    const e = estimate(r, 0);
    expect(e.avg).toBeGreaterThan(68);
    expect(e.dbl).toBeGreaterThan(0.25);
  });
  it('ältere Daten zählen weniger', () => {
    let r = createReal({ avg: 40, dbl: 0.1 });
    r = addSession(r, practiceSession(0, { darts: 600, points: 20000 })); // Average 100 (alt)
    r = addSession(r, practiceSession(100, { darts: 600, points: 12000 })); // Average 60 (neu)
    expect(estimate(r, 100).avg).toBeLessThan(estimate(r, 0).avg + 100);
    expect(estimate(r, 100).avg).toBeCloseTo(estimate(addSession(createReal({ avg: 40, dbl: 0.1 }), practiceSession(100, { darts: 600, points: 12000 })), 100).avg, -1);
  });
  it('prüft Eingaben', () => {
    expect(() => practiceSession(0, { darts: 2, points: 10 })).toThrow();
    expect(() => practiceSession(0, { darts: 30, points: 2000 })).toThrow();
    expect(() => practiceSession(0, { darts: 30, points: 100, tries: 2, hits: 3 })).toThrow();
  });
  it('applyReal ändert nur Scoring/Doppel/Checkout', () => {
    const c = createRealCareer({ seed: 3 });
    const real = addSession(createReal({ avg: 70, dbl: 0.24 }), practiceSession(0, { darts: 900, points: 21000, tries: 90, hits: 22 }));
    const p = applyReal(c.player, real, 0);
    expect(p.ratings.scoring).toBeGreaterThan(c.player.ratings.scoring);
    expect(p.ratings.mental).toBe(c.player.ratings.mental);
    expect(p.ratings.consistency).toBe(c.player.ratings.consistency);
    const next = advanceRealWeek({ ...c, real });
    expect(next.week).toBe(1);
    expect(next.player.age).toBeCloseTo(c.player.age + 1 / 52, 6);
  });
});

describe('Kurzformat', () => {
  it('halbiert Legs und Sätze, mindestens 1', () => {
    expect(scaleFormat({ setsToWin: 1, legsToWinSet: 9 }, true)).toEqual({ setsToWin: 1, legsToWinSet: 5 });
    expect(scaleFormat({ setsToWin: 7, legsToWinSet: 3, twoClear: true }, true)).toEqual({ setsToWin: 4, legsToWinSet: 2, twoClear: true });
    expect(scaleFormat({ setsToWin: 1, legsToWinSet: 1 }, true).legsToWinSet).toBe(1);
    const f = { setsToWin: 3, legsToWinSet: 3 };
    expect(scaleFormat(f, false)).toBe(f);
  });
});

describe('RealMatch', () => {
  it('Aufnahmen mindern den Rest; Gegner wirft nach dem Modell', () => {
    const m = mk();
    expect(m.current).toBe(0);
    m.enterVisit(100);
    expect(m.remaining[0]).toBe(401);
    expect(m.current).toBe(1);
    const v = m.opponentVisit();
    expect(v.darts.length).toBeGreaterThan(0);
    expect(v.darts.length).toBeLessThanOrEqual(3);
    expect(m.current).toBe(0);
    expect(humanStats(m).avg3).toBeCloseTo(100, 5);
  });
  it('lehnt Unmögliches ab', () => {
    const m = mk();
    expect(() => m.enterVisit(181)).toThrow();
    expect(() => m.enterVisit(179)).toThrow();
    expect(() => m.enterVisit(-1)).toThrow();
    expect(() => m.enterVisit(60.5)).toThrow();
    m.enterVisit(60); m.runOpponent();
    expect(() => m.enterVisit(60)).not.toThrow();
  });
  it('Bust: Rest bleibt, 0 Punkte, 3 Darts', () => {
    const m = mk({ setsToWin: 1, legsToWinSet: 3 });
    for (let i = 0; i < 4; i++) { m.enterVisit(100); m.runOpponent(); if (m.finished) break; }
    const rest = m.remaining[0];
    expect(rest).toBe(101);
    m.enterVisit(100); // lässt 1 übrig → Bust
    expect(m.remaining[0]).toBe(101);
    const t = m.turns.filter((x) => x.player === 0).at(-1);
    expect(t.bust).toBe(true);
    expect(t.score).toBe(0);
    expect(t.darts).toHaveLength(3);
  });
  it('Finish: Leg gehen an den Menschen, Doppelstatistik stimmt', () => {
    const m = mk({ setsToWin: 1, legsToWinSet: 1 }, 0, 11);
    // 501 in sieben Aufnahmen: 6×80 = 480 → Rest 21, dann Finish nicht möglich mit 1 Dart? 21 geht nicht mit einem Dart
    for (let i = 0; i < 6; i++) { m.enterVisit(80, {}); if (m.finished) break; m.runOpponent(); if (m.finished) break; }
    {
      expect(m.finished).toBe(false);
      expect(m.remaining[0]).toBe(21);
      expect(m.checkVisit(21, { darts: 1 })).toMatch(/nicht beenden/);
      m.enterVisit(21, { darts: 3, doubleTries: 2 });
      expect(m.finished).toBe(true);
      expect(m.winner).toBe(0);
      const s = humanStats(m);
      expect(s.legsWon).toBe(1);
      expect(s.doubleAttempts).toBe(2);
      expect(s.doubleHits).toBe(1);
      expect(s.highestFinish).toBe(21);
      const sess = matchSession(5, s, { won: true });
      expect(sess.tries).toBe(2);
      expect(sess.hits).toBe(1);
    }
  });
  it('Gegner kann ein Match gewinnen; Spielstand erhält sich über toJSON/fromJSON', () => {
    const m = mk({ setsToWin: 1, legsToWinSet: 2 }, 1, 5);
    m.runOpponent();
    m.enterVisit(26);
    const copy = RealMatch.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    expect(copy instanceof RealMatch).toBe(true);
    expect(copy.remaining).toEqual(m.remaining);
    copy.runOpponent(); m.runOpponent();
    expect(copy.remaining).toEqual(m.remaining); // gleicher Zufallszustand
    for (let i = 0; i < 80 && !m.finished; i++) { m.enterVisit(20); m.runOpponent(); }
    expect(m.finished).toBe(true);
    expect(m.winner).toBe(1);
  });
});

describe('Testphase ohne Gegner', () => {
  const solo = () => new RealMatch({ players: [me, GHOST], format: { setsToWin: 1, legsToWinSet: TEST_LEGS }, seed: 3, solo: true });
  it('der Mensch bleibt dran, das Match endet nach TEST_LEGS Legs', () => {
    const m = solo();
    let legs = 0;
    for (let i = 0; i < 400 && !m.finished; i++) {
      expect(m.current).toBe(0);
      const rest = m.remaining[0];
      const fin = rest <= 100 && ![163, 166, 169, 172, 173, 175, 176, 178, 179].includes(rest) && m.checkVisit(rest, { darts: 3 }) === null;
      m.enterVisit(fin ? rest : 60, { darts: 3, doubleTries: fin ? 1 : 0 });
      if (m.remaining[0] === 501) legs++;
    }
    expect(m.finished).toBe(true);
    expect(m.legs[0]).toBe(TEST_LEGS);
    expect(m.legResults.every((r) => r.winner === 0)).toBe(true);
    expect(m.runOpponent()).toEqual([]);
    const s = humanStats(m);
    expect(s.legsWon).toBe(TEST_LEGS);
    expect(s.doubleAttempts).toBeGreaterThanOrEqual(TEST_LEGS);
    expect(legs).toBe(TEST_LEGS - 1); // das letzte Leg beendet das Match, danach gibt es keinen neuen Start
  });
  it('überlebt toJSON/fromJSON', () => {
    const m = solo();
    m.enterVisit(100);
    const c = RealMatch.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    expect(c.solo).toBe(true);
    c.enterVisit(100);
    expect(c.current).toBe(0);
  });
  it('ohne Selbsteinschätzung: Werte kommen nur aus der Testphase', () => {
    let r = createReal({ test: true });
    expect(needsTest(r)).toBe(true);
    expect(estimate(r, 0).known).toBe(false);
    expect(r.prior).toBeNull();
    r = addSession(r, { ...practiceSession(0, { darts: 360, points: 6000, tries: 40, hits: 6 }), kind: 'test' });
    const e = estimate(r, 0);
    expect(e.known).toBe(true);
    expect(e.avg).toBeCloseTo(50, 5);
    expect(e.dbl).toBeCloseTo(0.15, 5);
    expect(needsTest(finishTest(r))).toBe(false);
    expect(needsTest({ prior: { avg: 40, dbl: 0.1 }, sessions: [] })).toBe(false); // ältere Karriere ohne Testphase
  });
});

describe('Dart für Dart', () => {
  const hit = (label) => hitAt(...{ T20: [0, -103], S20: [0, -130], D20: [0, -166], S5: [-30, -120], MISS: [999, 999], BULL: [0, 0], D16: [-1.5, 0] }[label]);
  it('drei Darts bilden eine Aufnahme, danach wirft der Gegner', () => {
    const m = mk();
    m.enterDart(hit('T20')); m.enterDart(hit('T20')); expect(m.current).toBe(0);
    const ev = m.enterDart(hit('T20'));
    expect(ev.turnEnded).toBe(true);
    expect(ev.turn.score).toBe(180);
    expect(m.remaining[0]).toBe(321);
    expect(m.current).toBe(1);
    expect(humanStats(m).c180).toBe(1);
    expect(() => m.enterDart(hit('T20'))).toThrow();
    m.runOpponent();
    expect(m.current).toBe(0);
  });
  it('Bust beendet die Aufnahme, Doppelversuche zählen automatisch', () => {
    const m = mk({ setsToWin: 1, legsToWinSet: 3 });
    m.remaining[0] = 40; m.turn.start = 40; // Rest 40: Doppel 20 wäre Finish
    const miss = m.enterDart(hit('MISS'));
    expect(miss.turnEnded).toBe(false);
    m.enterDart(hit('S20')); // Rest 20 → Doppelversuch
    expect(m.remaining[0]).toBe(20);
    const fin = m.enterDart(hit('D20')); // 40 > 20 → Bust
    expect(fin.turn.bust).toBe(true);
    expect(m.remaining[0]).toBe(40);
    const s = humanStats(m);
    expect(s.doubleAttempts).toBe(3);
  });
  it('Finish mit Doppel gewinnt das Leg', () => {
    const m = mk({ setsToWin: 1, legsToWinSet: 1 });
    m.remaining[0] = 40; m.turn.start = 40;
    const ev = m.enterDart(hit('D20'));
    expect(ev.legWon).toBe(true);
    expect(m.finished).toBe(true);
    expect(m.winner).toBe(0);
  });
  it('Solo: Aufnahme endet, der Mensch bleibt dran', () => {
    const m = new RealMatch({ players: [me, GHOST], format: { setsToWin: 1, legsToWinSet: 2 }, seed: 1, solo: true });
    for (let i = 0; i < 3; i++) m.enterDart(hit('S20'));
    expect(m.current).toBe(0);
    expect(m.remaining[0]).toBe(441);
  });
});

describe('Real-Life-Karriere', () => {
  it('createRealCareer: Testphase offen, Werte neutral, reproduzierbar, JSON-fest', () => {
    const c = createRealCareer({ name: 'Ich', seed: 7, age: 30 });
    expect(c.real.test.done).toBeFalsy();
    expect(c.player.age).toBe(30);
    expect(c.player.ratings.mental).toBe(50);
    expect(c.fin.cash).toBeGreaterThan(0);
    expect(createRealCareer({ name: 'Ich', seed: 7, age: 30 })).toEqual(c);
    expect(JSON.parse(JSON.stringify(c))).toEqual(c);
  });
});
