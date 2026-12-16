import { describe, it, expect } from 'vitest';
import { createTournament, runTournament, reportMatch, pendingMatch, simulatePending, standings, roundRobin, seedOrder } from '../src/core/tournament.js';

const mk = (id, v) => ({ id, ratings: { scoring: v, doubles: v, checkout: v, consistency: v, mental: v, stamina: v }, formTrend: 0 });
const pool = (n) => Array.from({ length: n }, (_, i) => mk(`s${i + 1}`, 90 - i * (50 / n)));
const lookup = (ps) => { const m = new Map(ps.map((p) => [p.id, p])); return (id) => m.get(id); };
const ids = (ps) => ps.map((p) => p.id);

describe('Hilfsfunktionen', () => {
  it('seedOrder: Nr. 1 und Nr. 2 treffen sich frühestens im Finale', () => {
    const o = seedOrder(16);
    expect(o.slice(0, 2)).toEqual([1, 16]);
    expect(o.indexOf(1)).toBeLessThan(8);
    expect(o.indexOf(2)).toBeGreaterThanOrEqual(8);
    expect([...o].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });
  it('roundRobin: jeder gegen jeden genau einmal, jeder Spieler höchstens einmal je Runde', () => {
    for (const n of [4, 5, 8]) {
      const rounds = roundRobin(n);
      const seen = new Set();
      for (const r of rounds) {
        const inRound = new Set();
        for (const [a, b] of r) { expect(inRound.has(a) || inRound.has(b)).toBe(false); inRound.add(a); inRound.add(b); seen.add(`${Math.min(a, b)}-${Math.max(a, b)}`); }
      }
      expect(seen.size).toBe((n * (n - 1)) / 2);
    }
  });
});

describe('K.-o.', () => {
  const prizes = { fromEnd: [30000, 16000, 10000, 6000, 3500, 2000, 1000, 500] };
  it('spielt 64er-Feld vollständig, 63 Spiele, Preisgeld verteilt sich nach Runde', () => {
    const ps = pool(64);
    const t = createTournament({ id: 'k', name: 'Test', entrants: ids(ps), seed: 5, legs: [8, 7, 6, 5], prizes });
    expect(runTournament(t, lookup(ps))).toBe(null);
    expect(t.done).toBe(true);
    expect(t.rounds.flatMap((r) => r.matches).length).toBe(63);
    expect(t.rounds.map((r) => r.name)).toEqual(['Letzte 64', 'Letzte 32', 'Letzte 16', 'Viertelfinale', 'Halbfinale', 'Finale']);
    const pz = t.result.prizes;
    expect(pz[t.result.winner]).toBe(30000);
    expect(pz[t.result.finalist]).toBe(16000);
    expect(Object.values(pz).filter((v) => v === 1000).length).toBe(32);
    expect(Object.keys(pz).length).toBe(64);
  });
  it('Formate nach Abstand zum Finale', () => {
    const ps = pool(16);
    const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), legs: [9, 8, 7, 6] });
    runTournament(t, lookup(ps));
    expect(t.rounds.map((r) => r.fmt.legsToWinSet)).toEqual([6, 7, 8, 9]);
  });
  it('Freilose: 12 Teilnehmer, Gesetzte 1–4 spielen die erste Runde nicht', () => {
    const ps = pool(12);
    const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), prizes });
    const byes = t.rounds[0].matches.filter((m) => m.bye).map((m) => m.winner).sort();
    expect(byes).toEqual(['s1', 's2', 's3', 's4']);
    runTournament(t, lookup(ps));
    expect(t.done).toBe(true);
    expect(t.rounds.flatMap((r) => r.matches).filter((m) => !m.bye).length).toBe(11);
  });
  it('stärkere Spieler gewinnen häufiger: Nr. 1 gewinnt öfter als Nr. 40 (Feld 64)', () => {
    const ps = pool(64);
    let top = 0; let low = 0;
    for (let s = 1; s <= 60; s++) {
      const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), seed: s, legs: [7], prizes });
      runTournament(t, lookup(ps));
      if (t.result.winner === 's1') top++;
      if (t.result.winner === 's40') low++;
    }
    expect(top).toBeGreaterThan(low);
    expect(top).toBeGreaterThan(5);
  });
  it('deterministisch und JSON-fest', () => {
    const ps = pool(32);
    const mkT = () => { const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), seed: 9, prizes }); runTournament(t, lookup(ps)); return t; };
    expect(JSON.stringify(mkT())).toBe(JSON.stringify(mkT()));
    const t = mkT();
    expect(JSON.parse(JSON.stringify(t))).toEqual(t);
  });
  it('stopAfter: Qualifikation, Sieger der Runde 2 qualifizieren sich', () => {
    const ps = pool(128);
    const t = createTournament({ id: 'q', name: 'Quali', entrants: ids(ps), stopAfter: 2, prizes: { exit: [0, 500], survivor: 1000 } });
    runTournament(t, lookup(ps));
    expect(t.done).toBe(true);
    expect(t.result.survivors.length).toBe(32);
    expect(t.result.winner).toBe(null);
    expect(t.result.prizes[t.result.survivors[0]]).toBe(1000);
    expect(Object.values(t.result.prizes).filter((v) => v === 500).length).toBe(32);
  });
});

describe('Mensch als Teilnehmer', () => {
  it('Lauf stoppt vor dem Spiel des Menschen, alle anderen Spiele der Runde sind gespielt', () => {
    const ps = pool(16);
    const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), seed: 3 });
    const pend = runTournament(t, lookup(ps), 's5');
    expect(pend).not.toBe(null);
    expect([pend.a, pend.b]).toContain('s5');
    const open = t.rounds[0].matches.filter((m) => m.winner === null);
    expect(open.length).toBe(1);
    expect(t.done).toBe(false);
  });
  it('Ergebnis melden, Lauf geht weiter; Verlierer scheidet aus und der Rest läuft durch', () => {
    const ps = pool(16);
    const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), seed: 3, prizes: { fromEnd: [100, 50, 30, 20, 10] } });
    let pend = runTournament(t, lookup(ps), 's5');
    const other = pend.a === 's5' ? pend.b : pend.a;
    reportMatch(t, pend.index, { winner: other, legs: [2, 5] });
    pend = runTournament(t, lookup(ps), 's5');
    expect(pend).toBe(null);
    expect(t.done).toBe(true);
    expect(t.exits.s5.text).toBe('Letzte 16');
    expect(t.result.prizes.s5).toBe(10);
  });
  it('Meldung falscher Sieger / doppelte Meldung wird abgewiesen', () => {
    const ps = pool(8);
    const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps) });
    const pend = runTournament(t, lookup(ps), 's1');
    expect(() => reportMatch(t, pend.index, { winner: 'zzz', legs: [1, 0] })).toThrow();
    reportMatch(t, pend.index, { winner: 's1', legs: [3, 0] });
    expect(() => reportMatch(t, pend.index, { winner: 's1', legs: [3, 0] })).toThrow();
  });
  it('Simulieren spielt das Menschenspiel und der Lauf kann fortgesetzt werden', () => {
    const ps = pool(16);
    const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), seed: 4 });
    const get = lookup(ps);
    let guard = 0;
    while (runTournament(t, get, 's2') && guard++ < 10) simulatePending(t, get, 's2');
    expect(t.done).toBe(true);
    expect(guard).toBeGreaterThan(0);
  });
  it('Zwischenstand überlebt JSON (Speichern mitten im Turnier)', () => {
    const ps = pool(16);
    const t = createTournament({ id: 'k', name: 'T', entrants: ids(ps), seed: 4 });
    runTournament(t, lookup(ps), 's3');
    const copy = JSON.parse(JSON.stringify(t));
    const p1 = pendingMatch(t, 's3');
    expect(pendingMatch(copy, 's3')).toEqual(p1);
    reportMatch(copy, p1.index, { winner: 's3', legs: [5, 0] });
    reportMatch(t, p1.index, { winner: 's3', legs: [5, 0] });
    runTournament(copy, lookup(ps), null); runTournament(t, lookup(ps), null);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(t));
  });
});

describe('Gruppen + K.-o.', () => {
  const prizes = { group: 1000, fromEnd: [50000, 25000, 15000, 8000, 4000] };
  it('32 Spieler: 8 Gruppen à 4, 48 Gruppenspiele, 16 im K.-o., Sieger bekommt Siegprämie', () => {
    const ps = pool(32);
    const t = createTournament({ id: 'g', name: 'Slam', kind: 'groups', entrants: ids(ps), seed: 2, prizes });
    expect(t.groups.length).toBe(8);
    expect(t.groups.every((g) => g.length === 4)).toBe(true);
    // Setztopf: die acht besten Gesetzten sind in verschiedenen Gruppen
    expect(new Set(t.groups.map((g) => g[0])).size).toBe(8);
    runTournament(t, lookup(ps));
    expect(t.done).toBe(true);
    expect(t.rounds.filter((r) => r.stage === 'groups').flatMap((r) => r.matches).length).toBe(48);
    expect(t.rounds.filter((r) => r.stage === 'ko').map((r) => r.name)).toEqual(['Letzte 16', 'Viertelfinale', 'Halbfinale', 'Finale']);
    expect(t.result.prizes[t.result.winner]).toBe(50000);
    expect(Object.values(t.result.prizes).filter((v) => v === 1000).length).toBe(16);
    expect(Object.values(t.result.prizes).filter((v) => v === 4000).length).toBe(8);
  });
  it('Kreuzpaarung: Gruppensieger trifft in Runde 1 auf den Zweiten der Nachbargruppe', () => {
    const ps = pool(16);
    const t = createTournament({ id: 'g', name: 'S', kind: 'groups', entrants: ids(ps), seed: 2 });
    runTournament(t, lookup(ps));
    const ko = t.rounds.find((r) => r.stage === 'ko');
    const winners = t.groups.map((_, gi) => standings(t, gi)[0].id);
    const seconds = t.groups.map((_, gi) => standings(t, gi)[1].id);
    expect(ko.matches[0].a).toBe(winners[0]);
    expect(ko.matches[0].b).toBe(seconds[1]);
    expect(ko.matches[1].a).toBe(winners[1]);
    expect(ko.matches[1].b).toBe(seconds[0]);
  });
  it('ungültige Feldgröße wird abgewiesen', () => {
    expect(() => createTournament({ id: 'g', name: 'S', kind: 'groups', entrants: ids(pool(12)) })).toThrow();
  });
  it('Mensch in der Gruppenphase: drei Spieltage, Spiel um Spiel', () => {
    const ps = pool(16);
    const t = createTournament({ id: 'g', name: 'S', kind: 'groups', entrants: ids(ps), seed: 6 });
    const get = lookup(ps);
    let days = 0;
    for (let pend = runTournament(t, get, 's9'); pend && days < 3; pend = runTournament(t, get, 's9')) { days++; reportMatch(t, pend.index, { winner: pend.a === 's9' ? pend.b : pend.a, legs: [1, 4] }); }
    expect(days).toBe(3);
    expect(t.exits.s9.text).toBe('Gruppenphase');
  });
});

describe('Liga', () => {
  it('8 Spieler: 7 Spieltage, 28 Spiele, Tabelle summiert sich, Preise nach Platz', () => {
    const ps = pool(8);
    const t = createTournament({ id: 'l', name: 'Liga', kind: 'league', entrants: ids(ps), seed: 1, prizes: { places: [100, 60, 40, 30, 20, 10, 5, 0] } });
    runTournament(t, lookup(ps));
    expect(t.done).toBe(true);
    expect(t.rounds.length).toBe(7);
    expect(t.rounds.flatMap((r) => r.matches).length).toBe(28);
    const table = standings(t);
    expect(table.reduce((s, r) => s + r.wins, 0)).toBe(28);
    expect(table.every((r) => r.played === 7)).toBe(true);
    expect(t.result.winner).toBe(table[0].id);
    expect(t.result.prizes[table[0].id]).toBe(100);
    expect(t.exits[table[7].id].text).toBe('Platz 8');
  });
});

describe('Liga mit Play-offs (Premier-League-Stil)', () => {
  it('7 Spieltage, dann Halbfinale 1–4 / 2–3 und Finale mit eigenen Legs; Plätze 1–4 aus den Play-offs', () => {
    const ps = pool(8);
    const t = createTournament({ id: 'l', name: 'Liga', kind: 'league', entrants: ids(ps), seed: 2, leagueLegs: 6, legs: [11, 10], playoff: true, prizes: { places: [100, 60, 40, 30, 20, 10, 5, 0] } });
    runTournament(t, lookup(ps));
    expect(t.done).toBe(true);
    expect(t.rounds.map((r) => r.name).slice(7)).toEqual(['Halbfinale', 'Finale']);
    expect(t.rounds[6].fmt.legsToWinSet).toBe(6);
    expect(t.rounds[7].fmt.legsToWinSet).toBe(10);
    expect(t.rounds[8].fmt.legsToWinSet).toBe(11);
    const table = standings(t);
    const semi = t.rounds[7].matches;
    expect([semi[0].a, semi[0].b]).toEqual([table[0].id, table[3].id]);
    expect([semi[1].a, semi[1].b]).toEqual([table[1].id, table[2].id]);
    const fin = t.rounds[8].matches[0];
    expect(t.result.winner).toBe(fin.winner);
    expect(t.result.prizes[t.result.winner]).toBe(100);
    expect(t.result.prizes[t.result.finalist]).toBe(60);
    expect(Object.values(t.result.prizes).sort((a, b) => b - a)).toEqual([100, 60, 40, 30, 20, 10, 5]);
    expect(t.exits[t.result.winner].text).toBe('Sieger');
  });
});
