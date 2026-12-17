import { describe, it, expect } from 'vitest';
import { createFinance, refreshExhibitions, settleExhibition, exhibitionFee, canAffordExhibition, EXHIB_MAX, EXHIB_TRAVEL, EXHIB_VALID } from '../src/core/economy.js';
import { newScoring, scoringAdd, scoringUndo, scoringStats, scoringSession, scoringDone, SCORING_VISITS, newBobs, bobsAdd, bobsUndo, bobsStats, bobsSession, bobsDone, bobsTarget } from '../src/core/drills.js';
import { createReal, estimate, addSession, practiceSession } from '../src/core/reallife.js';
import { EVENTS, prizeTable } from '../src/core/calendar.js';
import { createWorld, stepWorld } from '../src/core/world.js';
import { rankTable } from '../src/core/ranking.js';

const pool = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, rank: i + 1 }));

describe('Exhibitions', () => {
  it('Antrittsgeld wächst mit dem Ruf', () => {
    expect(exhibitionFee(5)).toBe(100);
    expect(exhibitionFee(50)).toBe(480);
    expect(exhibitionFee(100)).toBe(1600);
  });
  it('Einladungen entstehen deterministisch, höchstens zwei offen, laufen ab, Gegner stehen im Rang ≤ max(16, eigener Rang)', () => {
    let f = { ...createFinance(), reputation: 100 };
    let seen = 0;
    for (let w = 0; w < 40; w++) {
      f = refreshExhibitions(f, { week: w, seed: 5, pool, rank: 30 });
      expect(f.exhib.length).toBeLessThanOrEqual(EXHIB_MAX);
      for (const o of f.exhib) { expect(o.oppRank).toBeLessThanOrEqual(30); expect(o.until - o.week).toBe(EXHIB_VALID); seen++; }
    }
    expect(seen).toBeGreaterThan(10);
    const again = (() => { let g = { ...createFinance(), reputation: 100 }; for (let w = 0; w < 40; w++) g = refreshExhibitions(g, { week: w, seed: 5, pool, rank: 30 }); return g; })();
    expect(again).toEqual(f);
    const old = refreshExhibitions({ ...f, exhib: f.exhib }, { week: 999, seed: 5, pool: [], rank: 30 });
    expect(old.exhib).toEqual([]);
  });
  it('Abrechnung: Sieg zahlt Antrittsgeld + Prämie, Niederlage nur Antrittsgeld, jeweils minus Reise; Einladung verschwindet', () => {
    let f = { ...createFinance(), reputation: 100 };
    for (let w = 0; w < 30 && !f.exhib.length; w++) f = refreshExhibitions(f, { week: w, seed: 2, pool, rank: 10 });
    const o = f.exhib[0];
    expect(canAffordExhibition(f, o)).toBe(true);
    const win = settleExhibition(f, o.id, { won: true });
    const loss = settleExhibition(f, o.id, { won: false });
    expect(win.cash - f.cash).toBe(o.fee + o.bonus - EXHIB_TRAVEL);
    expect(loss.cash - f.cash).toBe(o.fee - EXHIB_TRAVEL);
    expect(win.exhib.find((x) => x.id === o.id)).toBeUndefined();
    expect(win.repBoost).toBeGreaterThan(loss.repBoost);
    expect(() => settleExhibition(win, o.id, { won: true })).toThrow();
  });
});

describe('Trainingsspiele', () => {
  it('Scoring-Runde: Summe, Average, 180er, Rückgängig, Ende nach 20 Aufnahmen, ungültige Eingaben', () => {
    let s = newScoring();
    s = scoringAdd(scoringAdd(scoringAdd(s, 180), 60), 41);
    expect(scoringStats(s)).toMatchObject({ darts: 9, points: 281, c180: 1, best: 180 });
    expect(scoringStats(s).avg).toBeCloseTo(281 / 3, 10);
    expect(scoringUndo(s).visits).toEqual([180, 60]);
    expect(() => scoringAdd(s, 181)).toThrow();
    expect(() => scoringAdd(s, 179)).toThrow();
    for (let i = 3; i < SCORING_VISITS; i++) s = scoringAdd(s, 45);
    expect(scoringDone(s)).toBe(true);
    expect(() => scoringAdd(s, 10)).toThrow();
    expect(scoringSession(4, s)).toMatchObject({ week: 4, kind: 'drill', darts: 60, tries: 0 });
  });
  it("Bob's 27: Punkte nach den Regeln, Rückgängig, Ende bei ≤ 0 oder nach D20", () => {
    let s = newBobs();
    expect(bobsTarget(s)).toBe(1);
    s = bobsAdd(s, 2);      // D1 zweimal: +4
    s = bobsAdd(s, 0);      // D2 nichts: −4
    s = bobsAdd(s, 1);      // D3 einmal: +6
    expect(s.score).toBe(27 + 4 - 4 + 6);
    expect(bobsStats(s)).toMatchObject({ tries: 9, hits: 3 });
    expect(bobsUndo(bobsUndo(bobsUndo(s)))).toEqual(newBobs());
    let z = newBobs();
    for (let i = 0; i < 20 && !bobsDone(z); i++) z = bobsAdd(z, 0);
    expect(bobsDone(z)).toBe(true);
    expect(z.score).toBeLessThanOrEqual(0);
    expect(() => bobsAdd(z, 1)).toThrow();
    let all = newBobs();
    for (let i = 0; i < 20; i++) all = bobsAdd(all, 1);
    expect(bobsDone(all)).toBe(true);
    expect(all.hits).toHaveLength(20);
  });
  it('Doppelübung zählt nur für die Doppelquote, nicht für den Average', () => {
    const base = addSession(createReal({ avg: 60, dbl: 0.2 }), practiceSession(0, { darts: 600, points: 12000 }));
    const bobs = bobsAdd(newBobs(), 3);
    const after = addSession(base, bobsSession(0, bobs));
    expect(estimate(after, 0).avg).toBeCloseTo(estimate(base, 0).avg, 10);
    expect(estimate(after, 0).dbl).toBeGreaterThan(estimate(base, 0).dbl);
    expect(estimate(after, 0).rawDarts).toBe(estimate(base, 0).rawDarts);
  });
});

describe('Preisgelder (echte PDC-Werte)', () => {
  it('WM: 1 Mio. für den Sieger, Pro Open = Players Championship mit 15.000 £, jede Tabelle fällt monoton', () => {
    expect(EVENTS.worlds.prizes.fromEnd[0]).toBe(1000000);
    expect(EVENTS.pro.prizes.fromEnd.slice(0, 3)).toEqual([15000, 10000, 6500]);
    for (const ev of Object.values(EVENTS)) {
      const t = prizeTable(ev);
      expect(t.length).toBeGreaterThan(0);
      const seq = ev.prizes.fromEnd ?? ev.prizes.places;
      if (seq) for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeLessThanOrEqual(seq[i - 1]);
    }
  });
  it('Die Liga (Premier League) zählt nicht für die Order of Merit, bringt aber Preisgeld', () => {
    expect(EVENTS.league.ranking).toBe(false);
    let w = createWorld({ seed: 4 });
    let seen = false;
    for (let i = 0; i < 31; i++) {
      const r = stepWorld(w);
      w = r.world;
      if (r.events.some((e) => e.id === 'league')) seen = true;
    }
    expect(seen).toBe(true);
    const ledgerSum = w.ledger.filter((e) => e.week === 30).flatMap((e) => Object.values(e.prizes)).reduce((a, b) => a + b, 0);
    const money = rankTable(w.players, w.ledger, w.week, w.cards).reduce((a, r) => a + r.money, 0);
    expect(money).toBeGreaterThan(0);
    expect(ledgerSum).toBeLessThan(2000000); // Liga-Preise (1 Mio.) sind nicht im Ledger
  });
  it('Preisgeldrang der Welt ähnelt der Realität: Rang 1 > 1 Mio., Rang 64 über 60.000 nach zwei Jahren', () => {
    let w = createWorld({ seed: 4 });
    for (let i = 0; i < 130; i++) w = stepWorld(w).world;
    const t = rankTable(w.players, w.ledger, w.week, w.cards);
    expect(t[0].money).toBeGreaterThan(1000000);
    expect(t[63].money).toBeGreaterThan(60000);
    expect(t[63].money).toBeLessThan(250000);
  });
});
