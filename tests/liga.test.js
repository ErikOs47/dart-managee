import { describe, it, expect } from 'vitest';
import { DIVISIONS, TEAMS, OFFSETS, SPAN, pairings, createLiga, joinLiga, leaveLiga, fixtures, nextFixture, dueFixture, tableOf, reportLiga, forfeitLiga, ligaPlayer, LIGA_NAME, played } from '../src/core/liga.js';
import { createRealCareer } from '../src/core/reallife.js';
import { finOf } from '../src/core/economy.js';
import { kindOf } from '../src/core/mystats.js';
import { HUMAN_ID } from '../src/core/world.js';

const fresh = (seed = 5, start = 3) => joinLiga(createRealCareer({ name: 'Erik', seed }), start);
const season = (c, legs) => { let end = null; while (!end) ({ career: c, end } = reportLiga(c, legs(c))); return { c, end }; };
const win = (c) => [DIVISIONS[c.liga.mine].legs, 0];
const lose = (c) => [0, DIVISIONS[c.liga.mine].legs];

describe('Pub-Liga', () => {
  it('Spielplan: jeder zweimal gegen jeden, einmal daheim, einmal auswärts, pro Spieltag jeder genau einmal', () => {
    const seen = new Set();
    for (let md = 0; md < OFFSETS.length; md++) {
      const g = pairings(md);
      expect(g.flat().sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      g.forEach(([a, b]) => seen.add(`${a}-${b}`));
    }
    expect(seen.size).toBe(TEAMS * (TEAMS - 1));
  });
  it('du beginnst in der Kneipenliga, alle Klassen sind voll, Namen eindeutig', () => {
    const l = createLiga({ seed: 1, start: 0 });
    expect(l.divs[0].ids).toContain(HUMAN_ID);
    l.divs.forEach((d) => expect(d.ids.length).toBe(TEAMS));
    const names = Object.values(l.players).map((p) => p.name);
    expect(names.length).toBe(DIVISIONS.length * TEAMS - 1);
    expect(new Set(names).size).toBe(names.length);
    const home = fixtures(l).filter((f) => f.home).length;
    expect(home).toBe(7);
  });
  it('Spieltag steht in seiner Woche an und bleibt offen, bis er gespielt ist', () => {
    const c = fresh(5, 3);
    expect(dueFixture(c.liga, 2)).toBeNull();
    expect(dueFixture(c.liga, 3).md).toBe(0);
    expect(dueFixture(c.liga, 9).md).toBe(0);
    const n = reportLiga(c, [3, 1]).career;
    expect(dueFixture(n.liga, 3)).toBeNull();
    expect(nextFixture(n.liga)).toMatchObject({ md: 1, week: 4 });
    expect(c.liga.divs[0].res.length).toBe(0); // Eingabe bleibt unverändert
  });
  it('Ergebnis und Tabelle stimmen, auch im Kurzformat und bei Nichtantritt', () => {
    let c = reportLiga(fresh(), [2, 1]).career; // Kurzformat: Erster auf 2
    expect(fixtures(c.liga)[0].res).toEqual([3, 1]);
    expect(tableOf(c.liga).find((r) => r.id === HUMAN_ID)).toMatchObject({ p: 1, w: 1, l: 0, lf: 3, la: 1, pts: 2 });
    c = forfeitLiga(c).career;
    expect(fixtures(c.liga)[1].res).toEqual([0, 3]);
    c.liga.divs.forEach((_, k) => { const t = tableOf(c.liga, k); expect(t.reduce((a, r) => a + r.pts, 0)).toBe(2 * 4 * 2); expect(t.reduce((a, r) => a + r.lf - r.la, 0)).toBe(0); });
  });
  it('Meister: Aufstieg, Preisgeld, Ruf; neue Saison beginnt später und leer', () => {
    const c0 = fresh();
    const { c, end } = season(c0, win);
    expect(end).toMatchObject({ season: 1, div: 0, rank: 1, move: 1, prize: 150 });
    expect(c.liga).toMatchObject({ mine: 1, season: 2, start: 3 + SPAN });
    expect(finOf(c).cash - finOf(c0).cash).toBe(150);
    expect(finOf(c).repBoost).toBeGreaterThan(finOf(c0).repBoost);
    expect(played(c.liga)).toBe(0);
    expect(end.table.every((r) => r.name && r.name !== '?')).toBe(true);
  });
  it('bis ganz nach oben und wieder hinunter; die Klassen bleiben immer voll', () => {
    let c = fresh(8, 0);
    const path = [];
    for (let s = 0; s < 12; s++) {
      const r = season(c, s < 6 ? win : lose);
      c = r.c; path.push(c.liga.mine);
      const all = c.liga.divs.flatMap((d) => d.ids);
      expect(new Set(all).size).toBe(DIVISIONS.length * TEAMS);
      expect(all.every((id) => id === HUMAN_ID || c.liga.players[id])).toBe(true);
      expect(Object.keys(c.liga.players).length).toBe(DIVISIONS.length * TEAMS - 1);
      expect(c.liga.divs[c.liga.mine].ids).toContain(HUMAN_ID);
    }
    expect(path).toEqual([1, 2, 3, 4, 4, 4, 3, 2, 1, 0, 0, 0]);
    expect(c.liga.history.length).toBe(12);
  });
  it('Pause: laufende Saison verfällt, die Klasse bleibt', () => {
    let { c } = season(fresh(), win);
    c = reportLiga(c, [3, 0]).career;
    c = leaveLiga(c);
    expect(nextFixture(c.liga)).toBeNull();
    c = joinLiga(c, 50);
    expect(c.liga).toMatchObject({ mine: 1, off: false, start: 50 });
    expect(played(c.liga)).toBe(0);
  });
  it('Gegnerstärke richtet sich nach deinem Start und der Weltstärke; die echte Welt bleibt unverändert', () => {
    const c = fresh();
    const p = c.liga.players[c.liga.divs[4].ids[0]];
    const at = (id, base = 45) => ligaPlayer(p, { ...c, scale: { id, lo: {}, base: { scoring: base, doubles: base, checkout: base } } }).ratings.scoring;
    expect(at('dorf')).toBeLessThan(at('standard'));
    expect(at('standard')).toBeLessThan(at('ehrgeizig'));
    expect(at('echt')).toBe(p.ratings.scoring);
    expect(at('standard', 30)).toBeLessThan(at('standard', 45));
  });
  it('gleicher Seed, gleiche Liga; speicherbar; eigene Matchart in der Statistik', () => {
    const a = reportLiga(fresh(), [3, 2]).career.liga;
    expect(reportLiga(JSON.parse(JSON.stringify(fresh())), [3, 2]).career.liga).toEqual(a);
    expect(kindOf({ ev: LIGA_NAME, friendly: false })).toBe('liga');
    expect(JSON.stringify(a).length).toBeLessThan(20000);
  });
});
