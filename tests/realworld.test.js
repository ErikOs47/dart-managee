import { describe, it, expect } from 'vitest';
import { PROS } from '../src/data/pros.js';
import { proList, expectedAvg, gameAvg } from '../src/core/realworld.js';
import { createWorld, withRealPros, addHuman, stepWorld, HUMAN_ID } from '../src/core/world.js';
import { createPlayer, capOf, overall, ATTRS } from '../src/core/player.js';
import { rankTable } from '../src/core/ranking.js';
import { countryName } from '../src/core/names.js';
import { makeScale, withCurve, scaleRating, worldCurve } from '../src/core/scale.js';
import { ratingFromAverage } from '../src/core/reallife.js';

const W = createWorld({ seed: 11 });
const table = (w) => rankTable(w.players, w.ledger, w.week, w.cards);

describe('Daten der Profis', () => {
  it('sind vollständig und plausibel: eindeutige Namen, bekannte Länder, Preisgeld absteigend', () => {
    expect(PROS.length).toBeGreaterThan(250);
    expect(new Set(PROS.map((p) => p[0])).size).toBe(PROS.length);
    for (const [name, land, born, money, avg, n, card] of PROS) {
      expect(name).toMatch(/^\S+( \S+)+$/);
      expect(countryName(land), `${name} ${land}`).not.toBe(land);
      if (born !== null) { expect(2027 - born).toBeGreaterThan(14); expect(2027 - born).toBeLessThan(75); }
      expect(money).toBeGreaterThan(0);
      if (avg === null) expect(n).toBe(0); else { expect(avg).toBeGreaterThan(55); expect(avg).toBeLessThan(110); expect(n).toBeGreaterThan(0); }
      expect([0, 1]).toContain(card);
    }
    const m = PROS.map((p) => p[3]);
    expect(m).toEqual([...m].sort((a, b) => b - a));
  });
  it('bekannte Werte: Littler führt, sein Average liegt nahe am veröffentlichten Saisonwert (101,86)', () => {
    const l = proList()[0];
    expect(l.name).toBe('Luke Littler');
    expect(Math.abs(l.avg - 101.86)).toBeLessThan(1);
  });
  it('wenige Matches ziehen den Average zur Erwartung des Rangs', () => {
    expect(gameAvg({ avg: 70, n: 1, rank: 100 })).toBeGreaterThan(85);
    expect(gameAvg({ avg: 98, n: 80, rank: 100 })).toBeGreaterThan(97);
    expect(gameAvg({ avg: null, n: 0, rank: 50 })).toBe(expectedAvg(50));
  });
});

describe('Welt mit echten Profis', () => {
  it('startet mit der echten Order of Merit: Rang und Preisgeld stimmen genau', () => {
    const byId = new Map(W.players.map((p) => [p.id, p]));
    const t = table(W);
    proList().slice(0, 150).forEach((p, i) => { expect(t[i].money).toBe(p.money); });
    expect(t.slice(0, 10).map((r) => byId.get(r.id).name)).toEqual(proList().slice(0, 10).map((p) => p.name));
    expect(W.players).toHaveLength(480);
  });
  it('Spielstärke folgt dem Average, Werte bleiben unter der persönlichen Obergrenze', () => {
    for (const p of W.players.filter((x) => x.pro)) {
      expect(p.ratings.scoring).toBeCloseTo(Math.min(100, ratingFromAverage(gameAvg(p.pro))), 5);
      for (const a of ATTRS) expect(p.ratings[a]).toBeLessThanOrEqual(capOf(p, a) + 1e-9);
    }
  });
  it('Karten: Top 64 plus die Karten bis Ende 2027; erfundene Spieler stehen hinter den Profis', () => {
    const t = table(W);
    expect(t.filter((r) => r.tourCard).length).toBe(64 + proList().filter((p) => p.card && p.rank > 64).length);
    const fill = W.players.filter((p) => !p.pro).map((p) => overall(p.ratings));
    expect(Math.max(...fill)).toBeLessThan(86);
    expect(JSON.stringify(JSON.parse(JSON.stringify(W)))).toBe(JSON.stringify(W));
  });
  it('bleibt über zwei Jahre stabil: die meisten Profis spielen noch, oben stehen Profis', () => {
    let w = W;
    for (let i = 0; i < 104; i++) w = stepWorld(w).world;
    expect(w.players.filter((p) => p.pro).length).toBeGreaterThan(190);
    const by = new Map(w.players.map((p) => [p.id, p]));
    expect(table(w).slice(0, 20).filter((r) => by.get(r.id).pro).length).toBeGreaterThanOrEqual(18);
    expect(table(w)[0].money).toBeLessThan(5e6);
    const ov = w.players.map((p) => overall(p.ratings)).sort((a, b) => b - a);
    expect(ov[127]).toBeGreaterThan(84); // Nachwuchs hält das Niveau der Tourkarten
  });
});

describe('Tausch in einer laufenden Karriere', () => {
  let old = addHuman(createWorld({ seed: 3, real: false }), createPlayer({ name: 'Ich', level: 30 }), 'DE');
  for (let i = 0; i < 60; i++) old = stepWorld(old).world;
  old.ledger.at(-5).prizes[HUMAN_ID] = 1234;
  old.cards[HUMAN_ID] = 200;
  old.entries[62] = ['amateur'];
  old.winners.push({ w: 50, e: 'pro', id: HUMAN_ID, n: 'Ich' });
  const snap = JSON.stringify(old);
  const n = withRealPros(old);
  it('behält Woche, eigenen Spieler, Geld, Karte, Anmeldungen und Siege', () => {
    expect(JSON.stringify(old)).toBe(snap);
    expect(n.week).toBe(60);
    expect(n.players.find((p) => p.human)).toEqual(old.players.find((p) => p.human));
    expect(table(n).find((r) => r.id === HUMAN_ID).money).toBe(1234);
    expect(n.cards[HUMAN_ID]).toBe(200);
    expect(n.entries).toEqual(old.entries);
    expect(n.winners.map((x) => x.n)).toEqual(['Ich']);
  });
  it('bringt die echte Rangliste, ohne dass alte Spieler-IDs wieder auftauchen', () => {
    expect(table(n)[0].money).toBe(proList()[0].money);
    const ids = new Set(old.players.filter((p) => !p.human).map((p) => p.id));
    expect(n.players.filter((p) => ids.has(p.id))).toEqual([]);
    expect(new Set(n.players.map((p) => p.id)).size).toBe(481);
    expect(stepWorld(n).world.week).toBe(61);
  });
  it('geht nicht mitten in einem Turnier', () => { expect(() => withRealPros({ ...old, session: {} })).toThrow(); });
});

describe('Weltstärke mit echten Profis', () => {
  const me = { scoring: 30, doubles: 30, checkout: 30 };
  const s = withCurve(makeScale(W, me), W);
  it('hält die Reihenfolge und verteilt das Feld gleichmäßig', () => {
    const at = (r) => scaleRating(s, 'scoring', W.players.map((p) => p.ratings.scoring).sort((a, b) => b - a)[r - 1]);
    const v = [1, 16, 64, 128, 256, 400].map(at);
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThan(v[i - 1]);
    expect(v[0] - v[3]).toBeGreaterThan(9); // Weg von der Tourkarte zur Spitze
    expect(v[3] - v[5]).toBeGreaterThan(9); // Weg von den Amateuren zur Tourkarte
  });
  it('„Echte Welt“ bleibt unverändert, erfundene Welten haben keine Kurve', () => {
    expect(scaleRating({ ...s, id: 'echt' }, 'scoring', 97)).toBe(97);
    expect(worldCurve(createWorld({ seed: 2, real: false }))).toBe(null);
  });
});
