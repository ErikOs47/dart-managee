import { describe, it, expect } from 'vitest';
import { Match } from '../src/core/match.js';
import { hitAt } from '../src/core/board.js';
import { makeSpec, targetPoint } from '../src/core/targets.js';

const ratings = { scoring: 70, doubles: 60, consistency: 60, mental: 60, stamina: 60 };
const players = [{ id: 'a', name: 'A', ratings }, { id: 'b', name: 'B', ratings }];
const mk = (format = { setsToWin: 1, legsToWinSet: 3 }, extra = {}) => new Match({ players, format, seed: 1, ...extra });

// Wirft mit festem Treffer (Regelwerk ohne Zufall)
const spec = (s) => { const [k, n] = [s[0], Number(s.slice(1))]; return s === 'BULL' ? makeSpec('B') : s === '25' ? makeSpec('OB') : makeSpec(k, n); };
function hit(m, s) {
  const p = targetPoint(spec(s));
  return m.registerDart({ aim: p, x: p.x, y: p.y, hit: hitAt(p.x, p.y) });
}
const turn = (m, ...ss) => ss.map((s) => hit(m, s)).at(-1);

describe('Matchablauf 501', () => {
  it('Start: beide 501, Spieler 0 beginnt, 3 Darts', () => {
    const m = mk();
    expect(m.remaining).toEqual([501, 501]);
    expect(m.current).toBe(0);
    expect(m.dartsLeft).toBe(3);
  });

  it('180: drei Treble 20, danach ist der Gegner dran', () => {
    const m = mk();
    const e = turn(m, 'T20', 'T20', 'T20');
    expect(e.turnEnded).toBe(true);
    expect(e.turn.score).toBe(180);
    expect(m.remaining).toEqual([321, 501]);
    expect(m.current).toBe(1);
    expect(m.dartsLeft).toBe(3);
  });

  it('Aufnahme endet nach genau drei Darts, nicht früher', () => {
    const m = mk();
    expect(hit(m, 'S20').turnEnded).toBe(false);
    expect(m.current).toBe(0);
    expect(m.dartsLeft).toBe(2);
    hit(m, 'S20');
    expect(hit(m, 'S20').turnEnded).toBe(true);
  });

  it('Bust (unter 0): Rest springt auf den Wert vor der Aufnahme, Aufnahme endet sofort', () => {
    const m = mk();
    m.remaining[0] = 40; m.turn.start = 40;
    hit(m, 'S5'); // 35
    const e = hit(m, 'T20'); // 35 - 60 < 0
    expect(e.dart.bust).toBe(true);
    expect(e.turnEnded).toBe(true);
    expect(e.turn.score).toBe(0); // Bust zählt 0 Punkte
    expect(e.turn.darts).toHaveLength(2);
    expect(m.remaining[0]).toBe(40);
    expect(m.current).toBe(1);
  });

  it('Bust auf Rest 1', () => {
    const m = mk();
    m.remaining[0] = 21; m.turn.start = 21;
    const e = hit(m, 'S20');
    expect(e.dart.bust).toBe(true);
    expect(e.dart.reason).toBe('rest-eins');
    expect(m.remaining[0]).toBe(21);
  });

  it('Bust auf 0 ohne Doppel; Bull-Finish dagegen gewinnt', () => {
    const m = mk();
    m.remaining[0] = 60; m.turn.start = 60;
    expect(hit(m, 'T20').dart.reason).toBe('kein-doppel');
    expect(m.remaining[0]).toBe(60);
    m.remaining[0] = 50; m.turn = { player: 0, start: 50, darts: [] };
    expect(hit(m, 'BULL').legWon).toBe(true);
  });

  it('Bust früherer Darts in der Aufnahme wird zurückgenommen (Rest vor der Aufnahme)', () => {
    const m = mk();
    m.remaining[0] = 100; m.turn.start = 100;
    hit(m, 'T20'); // 40
    hit(m, 'S20'); // 20
    const e = hit(m, 'T20'); // < 0
    expect(e.dart.bust).toBe(true);
    expect(m.remaining[0]).toBe(100);
  });

  it('Checkout nur mit Doppel; Leg gewonnen, Rest zurückgesetzt, Anwurf wechselt', () => {
    const m = mk();
    m.remaining[0] = 40; m.turn.start = 40;
    const e = hit(m, 'D20');
    expect(e.legWon).toBe(true);
    expect(e.setWon).toBe(false);
    expect(m.legs).toEqual([1, 0]);
    expect(m.remaining).toEqual([501, 501]);
    expect(m.current).toBe(1); // Gegner wirft das zweite Leg an
    expect(m.legNumber).toBe(1);
  });
});

describe('Legs, Sätze und Matchende', () => {
  it('Neun-Darter gewinnt das Leg und wird gezählt', () => {
    const m = mk();
    turn(m, 'T20', 'T20', 'T20'); turn(m, 'S1', 'S1', 'S1');
    turn(m, 'T20', 'T20', 'T20'); turn(m, 'S1', 'S1', 'S1');
    const e = turn(m, 'T20', 'T19', 'D12'); // 501 - 360 - 141 = 0
    expect(e.legWon).toBe(true);
    const s = m.stats[0];
    expect(s.nineDarters).toBe(1);
    expect(s.bestLeg).toBe(9);
    expect(s.highestFinish).toBe(141);
    expect(s.c180).toBe(2);
    expect(s.legsWon).toBe(1);
  });

  function winLeg(m, p) {
    // Der Spieler p gewinnt ein Leg durch direkte Reste (Gegner wirft nichts Sinnvolles)
    if (m.current !== p) { turn(m, 'S1', 'S1', 'S1'); }
    m.remaining[p] = 40; m.turn = { player: p, start: 40, darts: [] };
    return hit(m, 'D20');
  }

  it('Anwurf wechselt in jedem Leg, auch nach Beginn des nächsten Satzes', () => {
    const m = mk({ setsToWin: 2, legsToWinSet: 2 });
    expect(m.current).toBe(0);                       // Satz 1, Leg 1: A
    winLeg(m, 0); expect(m.current).toBe(1);          // Leg 2: B
    const e = winLeg(m, 0);                           // A gewinnt Satz 1 (2:0)
    expect(e.setWon).toBe(true);
    expect(m.sets).toEqual([1, 0]);
    expect(m.legs).toEqual([0, 0]);
    expect(m.current).toBe(1);                        // Satz 2 beginnt B (Satz-Anwurf wechselt)
    winLeg(m, 1);                                     // B gewinnt Leg 1 von Satz 2
    expect(m.current).toBe(0);                        // Leg 2 von Satz 2: A
  });

  it('Satz geht an den, der zuerst die Legs erreicht; Match endet bei den Gewinnsätzen', () => {
    const m = mk({ setsToWin: 2, legsToWinSet: 2 });
    winLeg(m, 0); winLeg(m, 1);
    expect(m.legs).toEqual([1, 1]);
    winLeg(m, 0); // 2:1 → Satz an A
    expect(m.sets).toEqual([1, 0]);
    winLeg(m, 1); winLeg(m, 1); // Satz an B
    expect(m.sets).toEqual([1, 1]);
    winLeg(m, 0); winLeg(m, 0);
    expect(m.finished).toBe(true);
    expect(m.winner).toBe(0);
    expect(m.sets).toEqual([2, 1]);
    expect(() => m.registerDart({ hit: hitAt(0, 0) })).toThrow();
    expect(() => m.throwAt({ x: 0, y: 0 })).toThrow();
  });

  it('Nur-Legs-Match (Erster auf 3) endet bei 3 Legs', () => {
    const m = mk({ setsToWin: 1, legsToWinSet: 3 });
    winLeg(m, 1); winLeg(m, 0); winLeg(m, 1);
    expect(m.finished).toBe(false);
    const e = winLeg(m, 1);
    expect(e.matchWon).toBe(true);
    expect(m.winner).toBe(1);
  });
});

describe('Statistik', () => {
  it('Average = Punkte/Darts×3, Bust zählt 0 Punkte aber die Darts', () => {
    const m = mk();
    turn(m, 'T20', 'T20', 'T20');           // A: 180 in 3 Darts
    turn(m, 'S20', 'S20', 'S20');           // B: 60 in 3 Darts
    m.remaining[0] = 40; m.turn = { player: 0, start: 40, darts: [] };
    turn(m, 'T20');                          // A: Bust mit 1 Dart (Punkte 0)
    const s = m.stats;
    expect(s[0].darts).toBe(4);
    expect(s[0].points).toBe(180);
    expect(s[0].avg3).toBeCloseTo((180 / 4) * 3);
    expect(s[0].busts).toBe(1);
    expect(s[1].avg3).toBeCloseTo(60);
  });

  it('Aufnahmeklassen 60+/100+/140+/180', () => {
    const m = mk();
    turn(m, 'S20', 'S20', 'S20'); turn(m, 'S1', 'S1', 'S1'); // 60
    turn(m, 'T20', 'S20', 'S20'); turn(m, 'S1', 'S1', 'S1'); // 100
    turn(m, 'T20', 'T20', 'S20'); turn(m, 'S1', 'S1', 'S1'); // 140
    turn(m, 'T20', 'T20', 'T20'); turn(m, 'S1', 'S1', 'S1'); // 180
    const s = m.stats[0];
    expect([s.c60, s.c100, s.c140, s.c180]).toEqual([1, 1, 1, 1]);
  });

  it('Doppelquote: Darts bei Rest ≤ 40 gerade bzw. 50 zählen als Versuch', () => {
    const m = mk();
    m.remaining[0] = 32; m.turn = { player: 0, start: 32, darts: [] };
    hit(m, 'S1');  // Wurf bei Rest 32 = Doppelversuch (verfehlt)
    hit(m, 'S16'); // Wurf bei Rest 31: kein Doppelrest, kein Versuch
    const s = m.statsLive[0]; // Aufnahme läuft noch
    expect(s.doubleAttempts).toBe(1);
    expect(s.doubleHits).toBe(0);
    hit(m, 'S1'); // Rest 30 (3. Dart) – Aufnahme endet
    m.remaining[0] = 16; m.turn = { player: 0, start: 16, darts: [] };
    hit(m, 'D8');
    expect(m.stats[0]).toMatchObject({ doubleAttempts: 2, doubleHits: 1, checkoutPct: 0.5 });
  });

  it('erste-9-Average zählt nur die ersten drei Aufnahmen jedes Legs', () => {
    const m = mk();
    turn(m, 'T20', 'T20', 'T20'); turn(m, 'S1', 'S1', 'S1'); // A: 180 → 321
    turn(m, 'T20', 'T20', 'T20'); turn(m, 'S1', 'S1', 'S1'); // A: 180 → 141
    turn(m, 'T20', 'T20', 'T20'); turn(m, 'S1', 'S1', 'S1'); // A: Bust beim 3. Dart (141−180 < 0) → 0 Punkte
    turn(m, 'S20', 'S20', 'S20'); turn(m, 'S1', 'S1', 'S1'); // A: 60 → 81 (4. Aufnahme, zählt nicht mehr für First 9)
    const s = m.stats[0];
    expect(s.first9Avg).toBeCloseTo((360 / 9) * 3); // 120
    expect(s.avg3).toBeCloseTo((420 / 12) * 3); // 105
    expect(s.busts).toBe(1);
  });
});
