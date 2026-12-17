import { describe, it, expect } from 'vitest';
import { select, aggregate, bySeason, delta, kindOf, seasonOf } from '../src/core/mystats.js';
import { winnersOf, titleTable, earnTable, seasonRace, profile, fieldStats, yearOf } from '../src/core/worldstats.js';
import { createWorld, stepWorld } from '../src/core/world.js';
import { computeStats } from '../src/core/stats.js';
import { makeMatchRecord } from '../src/core/history.js';

const rec = (week, o = {}) => ({ week, opp: 'x', name: 'X', won: true, legs: [3, 1], friendly: false, ev: '', darts: 60, pts: 1500, avg: 75, tries: 10, hits: 3, c180: 1, c140: 2, c100: 3, hf: 100, bl: 15, f3p: 240, f3v: 4, f9p: 1000, f9d: 36, ...o });

describe('Meine Statistik', () => {
  it('Statistik liefert erste Aufnahme und erste 9 Darts je Leg', () => {
    const turn = (leg, score, extra = {}) => ({ player: 0, legNumber: leg, start: 501, score, bust: false, checkout: false, darts: [{ before: 501 }, { before: 400 }, { before: 300 }], ...extra });
    const s = computeStats([turn(1, 100), turn(1, 60), turn(1, 80), turn(1, 40), turn(2, 140), turn(2, 100)], 1)[0];
    expect(s.first3Points).toBe(240);
    expect(s.first3Visits).toBe(2);
    expect(s.first3Avg).toBe(120);
    expect(s.first9Points).toBe(240 + 240);          // Leg 1: 100+60+80, Leg 2: 140+100
    expect(s.first9Darts).toBe(15);
    const r = makeMatchRecord({ week: 1, opp: 'o', name: 'O', won: true, legs: [1, 0], stats: s });
    expect(r).toMatchObject({ f3p: 240, f3v: 2, f9p: 480, f9d: 15 });
  });
  it('Zeiträume: letzte 4 Wochen, Saison, Gesamt, Vorperiode; Matchart', () => {
    const ms = [rec(2), rec(40, { friendly: true }), rec(52), rec(60, { friendly: true, ev: 'Exhibition' }), rec(100), rec(104, { friendly: true })];
    expect(select(ms, { week: 105, period: 'all' })).toHaveLength(6);
    expect(select(ms, { week: 105, period: 'season' }).map((m) => m.week)).toEqual([104]);
    expect(select(ms, { week: 105, period: '4w' }).map((m) => m.week)).toEqual([104]);          // (101, 105]
    expect(select(ms, { week: 105, period: '52w' }).map((m) => m.week)).toEqual([60, 100, 104]);  // (53, 105]
    expect(select(ms, { week: 105, period: '52w', previous: true }).map((m) => m.week)).toEqual([2, 40, 52]); // (1, 53]
    expect(select(ms, { week: 105, period: 'season', previous: true }).map((m) => m.week)).toEqual([52, 60, 100]);
    expect(select(ms, { week: 105, kind: 'exhib' }).map((m) => m.week)).toEqual([60]);
    expect(select(ms, { week: 105, kind: 'train' }).map((m) => m.week)).toEqual([40, 104]);
    expect(kindOf(rec(1))).toBe('tour');
    expect(seasonOf(0)).toBe(1); expect(seasonOf(52)).toBe(2);
  });
  it('Kennzahlen: Average aus Punkten, Doppelquote, 180er, First 3/First 9, alte Datensätze ohne diese Werte', () => {
    const old = rec(5, { f3v: undefined, f3p: undefined, f9p: undefined, f9d: undefined, c140: undefined, c100: undefined, pts: undefined, avg: 60, darts: 90 });
    const a = aggregate([rec(1), rec(2, { won: false, hits: 1, tries: 10, pts: 900, darts: 60 }), old]);
    expect(a.matches).toBe(3);
    expect(a.won).toBe(2);
    expect(a.avg).toBeCloseTo(((1500 + 900 + 1800) / (60 + 60 + 90)) * 3, 8);     // alter Datensatz: avg × darts / 3
    expect(a.dbl).toBeCloseTo((3 + 1 + 3) / 30, 8);
    expect(a.c180).toBe(3);
    expect(a.first3).toBe(60);                                                      // 480 / 8
    expect(a.first9).toBeCloseTo(((2000) / 72) * 3, 8);
    expect(a.known).toBe(2);
    expect(a.highestFinish).toBe(100);
    expect(a.bestLeg).toBe(15);
    expect(aggregate([])).toMatchObject({ matches: 0, avg: null, dbl: null, first3: null, first9: null });
  });
  it('Saison für Saison und Vergleich', () => {
    const ms = [rec(3, { pts: 1200, avg: 60 }), rec(60, { pts: 1800, avg: 90 })];
    const rows = bySeason(ms);
    expect(rows.map((r) => r.season)).toEqual([2, 1]);
    const d = delta(aggregate([ms[1]]), aggregate([ms[0]]));
    expect(d.avg).toBeCloseTo(30, 8);
    expect(delta(aggregate([]), aggregate([ms[0]])).avg).toBeNull();
  });
});

describe('Weltstatistik', () => {
  let w = createWorld({ seed: 4 });
  for (let i = 0; i < 120; i++) w = stepWorld(w).world;
  it('Sieger werden aufgezeichnet: WM jedes Jahr, Jahr aus der Woche', () => {
    const wm = winnersOf(w, 'worlds');
    expect(wm).toHaveLength(2);
    expect(wm.map((x) => x.year)).toEqual([2, 1]);
    expect(wm[0].week).toBe(103);
    expect(yearOf(0)).toBe(1); expect(yearOf(52)).toBe(2);
  });
  it('Titel-, Gewinn- und Saisontabelle sind sortiert und konsistent', () => {
    const tt = titleTable(w, 10);
    for (let i = 1; i < tt.length; i++) expect(tt[i - 1].titles >= tt[i].titles).toBe(true);
    expect(tt.reduce((a, t) => a + t.titles, 0)).toBeLessThanOrEqual(w.winners.length);
    const earn = earnTable(w, 10);
    for (let i = 1; i < earn.length; i++) expect(earn[i - 1].money >= earn[i].money).toBe(true);
    expect(earn[0].money).toBeGreaterThan(1000000);
    const race = seasonRace(w, 10);
    expect(race[0].rank).toBe(1);
    for (let i = 1; i < race.length; i++) expect(race[i - 1].money >= race[i].money).toBe(true);
  });
  it('Profil und Feldstatistik', () => {
    const top = titleTable(w, 1)[0];
    const p = profile(w, top.id);
    expect(p.titles).toBe(top.titles);
    expect(p.rank).toBeGreaterThan(0);
    expect(profile(w, 'gibt-es-nicht')).toBeNull();
    const f = fieldStats(w);
    expect(f.count).toBe(w.players.filter((x) => !x.human).length);
    expect(f.youngest[0].age).toBeLessThanOrEqual(f.oldest[0].age);
    expect(f.countries.length).toBeGreaterThan(0);
  });
  it('Spielstand bleibt JSON-fest, alte Welten ohne Aufzeichnung funktionieren', () => {
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
    const old = { ...w, winners: undefined, earn: undefined };
    expect(winnersOf(old, 'worlds')).toEqual([]);
    expect(titleTable(old)).toEqual([]);
    expect(earnTable(old)).toEqual([]);
  });
});
