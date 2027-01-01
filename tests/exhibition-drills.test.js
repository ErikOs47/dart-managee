import { describe, it, expect } from 'vitest';
import { createFinance, refreshExhibitions, settleExhibition, exhibitionFee, canAffordExhibition, EXHIB_MAX, EXHIB_TRAVEL, EXHIB_VALID } from '../src/core/economy.js';
import { CATALOG, CHECKABLE, startDrill, drillAdd, drillUndo, drillDone, drillPrompt, drillSummary, drillInput, drillSession, measureOf } from '../src/core/drills.js';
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
  const run = (key, values, seed = 1) => values.reduce((st, v) => drillAdd(st, v), startDrill(key, { seed }));
  it('Katalog: jede Übung startet, hat Titel, Eingabeart und eine Wirkung auf die Werte', () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(15);
    for (const c of CATALOG) {
      const st = startDrill(c.key, { seed: 3 });
      expect(drillPrompt(st).title).toBeTruthy();
      expect(['number', 'buttons', 'finish', 'shanghai']).toContain(drillInput(st));
      expect(['avg', 'doubles', 'none']).toContain(measureOf(c));
      expect(drillDone(st)).toBe(false);
      expect(drillSession(0, st)).toBeNull();
    }
  });
  it('Scoring-Runde und Count Up: Summe, Average, 180er, Rückgängig, Ende, ungültige Eingaben', () => {
    let s = run('scoring', [180, 60, 41]);
    expect(drillSession(4, s)).toMatchObject({ week: 4, kind: 'drill', darts: 9, points: 281, c180: 1, tries: 0 });
    expect(drillSummary(s).main).toBe('Ø 93,7');
    expect(drillUndo(s).entries).toEqual([180, 60]);
    expect(() => drillAdd(s, 181)).toThrow();
    expect(() => drillAdd(s, 179)).toThrow();
    s = run('scoring', Array(20).fill(45));
    expect(drillDone(s)).toBe(true);
    expect(() => drillAdd(s, 10)).toThrow();
    expect(drillDone(run('countup', Array(8).fill(60)))).toBe(true);
  });
  it("Bob's 27: Punkte nach den Regeln, Ende bei ≤ 0 oder nach D20, Sitzung nur für Doppel", () => {
    let s = run('bobs27', [2, 0, 1]);                       // +4, −4, +6
    expect(drillSummary(s).main).toBe('Punkte 33');
    expect(drillSession(0, s)).toMatchObject({ dblOnly: true, tries: 9, hits: 3, points: 0 });
    let z = startDrill('bobs27');
    while (!drillDone(z)) z = drillAdd(z, 0);
    expect(z.entries.length).toBeLessThan(20);
    expect(() => drillAdd(z, 1)).toThrow();
    expect(drillDone(run('bobs27', Array(20).fill(1)))).toBe(true);
  });
  it('Around the Clock und Round the World: Dart für Dart, Treffer rückt weiter, Ende nach 21 Treffern', () => {
    let s = run('atc', [0, 1, 1, 0]);
    expect(drillPrompt(s).title).toBe('Ziel: 3');
    expect(drillSession(0, s)).toMatchObject({ info: true, darts: 4 });
    s = run('rtw', Array(21).fill(1));
    expect(drillDone(s)).toBe(true);
    expect(drillSession(0, s)).toMatchObject({ dblOnly: true, tries: 21, hits: 21 });
    expect(drillPrompt(run('rtw', [1])).title).toBe('Ziel: D2');
  });
  it('Checkout-Übungen: Ziele aus dem Seed, nur ausmachbare Werte, Sitzung zählt Doppelversuche und Treffer', () => {
    for (const key of ['rcheck', 'c4160', 'catch40']) {
      let s = startDrill(key, { seed: 9 });
      const seen = [];
      for (let i = 0; i < 10; i++) { seen.push(Number(drillPrompt(s).title.split(' ')[1])); s = drillAdd(s, { d: i % 2 ? 0 : 2, dt: i % 2 ? 3 : 1 }); }
      for (const n of seen) { expect(CHECKABLE).toContain(n); }
      if (key === 'c4160') for (const n of seen) expect(n >= 41 && n <= 60).toBe(true);
      if (key === 'catch40') for (const n of seen) expect(n >= 61 && n <= 100).toBe(true);
      expect(drillDone(s)).toBe(true);
      expect(drillSession(0, s)).toMatchObject({ dblOnly: true, hits: 5, tries: 20 });
      expect(startDrill(key, { seed: 9 })).toEqual(startDrill(key, { seed: 9 }));
    }
    expect(() => drillAdd(startDrill('rcheck'), { d: 2, dt: 0 })).toThrow();   // Checkout ohne Doppeldart
    expect(() => drillAdd(startDrill('rcheck'), { d: 4, dt: 1 })).toThrow();   // mehr als 3 Darts
    expect(() => drillAdd(startDrill('catch40'), { d: 6, dt: 2 })).not.toThrow();
  });
  it('121: Erfolg = nächster Wert, Misserfolg = zurück zur Basis, Erfolg in 3 Darts setzt die Basis', () => {
    let s = startDrill('c121');
    expect(drillPrompt(s).title).toBe('Checkout 121');
    s = drillAdd(s, { d: 3, dt: 1 });          // 121 in 3 Darts → Basis 121, weiter mit 122
    s = drillAdd(s, { d: 5, dt: 2 });          // 122 in 5 Darts → 123, Basis bleibt 121
    expect(drillPrompt(s).title).toBe('Checkout 123');
    s = drillAdd(s, { d: 0, dt: 3 });          // Fehlschlag → zurück zur Basis 121
    expect(drillPrompt(s).title).toBe('Checkout 121');
    expect(drillPrompt(startDrill('c81')).title).toBe('Checkout 81');
  });
  it('JDC Challenge: Shanghai-Bonus, Doppelteil 50/100, Höchstpunktzahl 3380, Stufen', () => {
    let s = startDrill('jdc');
    for (let i = 0; i < 6; i++) s = drillAdd(s, { s: 1, d: 1, t: 1 });
    expect(drillInput(s)).toBe('buttons');
    for (let i = 0; i < 21; i++) s = drillAdd(s, 1);
    expect(drillInput(s)).toBe('shanghai');
    for (let i = 0; i < 6; i++) s = drillAdd(s, { s: 1, d: 1, t: 1 });
    expect(drillDone(s)).toBe(true);
    expect(drillSummary(s).main).toBe('3380 Punkte');
    expect(drillSummary(s).sub).toContain('Schwarz');
    expect(drillSession(0, s)).toMatchObject({ dblOnly: true, tries: 21, hits: 21 });
    expect(drillSummary(run('jdc', [{ s: 3, d: 0, t: 0 }])).main).toBe('30 Punkte');
    expect(() => drillAdd(startDrill('jdc'), { s: 2, d: 2, t: 0 })).toThrow();
  });
  it('99 Darts, 170 und Cricket Count Up', () => {
    let s = run('99-D20', Array(33).fill(1));
    expect(drillDone(s)).toBe(true);
    expect(drillSession(0, s)).toMatchObject({ dblOnly: true, tries: 99, hits: 33 });
    expect(drillSession(0, run('99-T20', [2, 1]))).toMatchObject({ info: true });
    expect(drillSummary(run('r170', [3, 1, 3])).main).toBe('2 Finishes');
    let c = run('cricket', [9, 6, 3, 3, 3, 3]);
    expect(() => drillAdd(c, 7)).toThrow();      // Bull-Runde: höchstens 6 Marks
    c = drillAdd(c, 4);
    expect(drillSummary(c).main).toBe('31 Marks');
  });
  it('Doppelübung und reines Protokoll verändern den Average nicht, Doppelübung die Doppelquote', () => {
    const base = addSession(createReal({ avg: 60, dbl: 0.2 }), practiceSession(0, { darts: 600, points: 12000 }));
    const e0 = estimate(base, 0);
    const bobs = addSession(base, drillSession(0, run('bobs27', [3])));
    expect(estimate(bobs, 0).avg).toBeCloseTo(e0.avg, 10);
    expect(estimate(bobs, 0).dbl).toBeGreaterThan(e0.dbl);
    const atc = addSession(base, drillSession(0, run('atc', [1, 1, 1])));
    expect(estimate(atc, 0)).toMatchObject({ avg: e0.avg, dbl: e0.dbl, rawDarts: e0.rawDarts });
    const cu = addSession(base, drillSession(0, run('countup', Array(8).fill(100))));
    expect(estimate(cu, 0).avg).toBeGreaterThan(e0.avg);
  });
});

describe('Preisgelder (echte PDC-Werte)', () => {
  it('WM: 1 Mio. für den Sieger, Players Championship 2 × 15.000 £ je Zweierblock, jede Tabelle fällt monoton', () => {
    expect(EVENTS.worlds.prizes.fromEnd[0]).toBe(1000000);
    expect(EVENTS.pro.prizes.fromEnd.slice(0, 3)).toEqual([30000, 20000, 13000]);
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
