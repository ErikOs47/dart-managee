import { describe, it, expect, beforeAll } from 'vitest';
import { createRng } from '../src/core/rng.js';
import { ATTRS, overall, createCareer, playWeek, capOf, learningAge } from '../src/core/player.js';
import { createWorld, stepWorld, playEvent, seedOrder, careerProgress, retireChance, PRIZE_TOTAL, PRIZES, FIELD, SEEDED, MAX_AGE } from '../src/core/world.js';
import { rankTable, moneyTable, strengthRank, RANKING_WEEKS, TOUR_CARDS } from '../src/core/ranking.js';
import { COUNTRIES, makeName } from '../src/core/names.js';

const W = createWorld({ seed: 4 });

describe('Namen', () => {
  it('sind einmalig und aus Vor- und Nachname zusammengesetzt', () => {
    const rng = createRng(1);
    const taken = new Set();
    for (let i = 0; i < 2000; i++) makeName(COUNTRIES[i % COUNTRIES.length], rng, taken);
    expect(taken.size).toBe(2000);
    for (const n of taken) expect(n.split(' ').length).toBeGreaterThanOrEqual(2);
  });
});

describe('Generierung', () => {
  it('ist aus dem Seed reproduzierbar und besteht aus 480 Spielern mit eindeutigen IDs und Namen', () => {
    expect(createWorld({ seed: 4 })).toEqual(W);
    expect(createWorld({ seed: 5 }).players[0].name).not.toBe(W.players[0].name);
    expect(W.players).toHaveLength(480);
    expect(new Set(W.players.map((p) => p.id)).size).toBe(480);
    expect(new Set(W.players.map((p) => p.name)).size).toBe(480);
  });
  it('Werte liegen innerhalb der persönlichen Obergrenzen, Alter 16–66, mehrere Länder', () => {
    for (const p of W.players) {
      for (const a of ATTRS) { expect(p.ratings[a]).toBeLessThanOrEqual(capOf(p, a) + 1e-9); expect(p.ratings[a]).toBeGreaterThan(0); }
      expect(p.age).toBeGreaterThanOrEqual(16);
      expect(p.age).toBeLessThanOrEqual(66);
      expect(p.injuredWeeks).toBe(0);
    }
    expect(new Set(W.players.map((p) => p.country)).size).toBeGreaterThanOrEqual(10);
  });
  it('Leistungsverteilung: Spitze ≥ 88, Tourkarten-Grenze (128.) 65–80, Median unter der Grenze', () => {
    const ov = W.players.map((p) => overall(p.ratings)).sort((a, b) => b - a);
    expect(ov[0]).toBeGreaterThan(88);
    expect(ov[127]).toBeGreaterThan(65);
    expect(ov[127]).toBeLessThan(80);
    expect(ov[240]).toBeLessThan(ov[127] - 4);
  });
  it('Altersverlauf: junge Spieler sind im Schnitt schwächer als Spieler im Leistungsalter (bei gleichem Pool)', () => {
    const avg = (f) => { const x = W.players.filter(f); return x.reduce((a, p) => a + overall(p.ratings) / x.length, 0); };
    expect(avg((p) => p.age >= 26 && p.age < 34)).toBeGreaterThan(avg((p) => p.age < 20) + 4);
  });
  it('careerProgress steigt bis 34 und bleibt dann flach (der Abbau kommt aus dem Alterungsprofil)', () => {
    expect(careerProgress(16)).toBeLessThan(careerProgress(22));
    expect(careerProgress(22)).toBeLessThan(careerProgress(30));
    expect(careerProgress(34)).toBe(1);
    expect(careerProgress(50)).toBe(1);
  });
  it('Alterungsprofile sind individuell: Beginn 31–54, breite Streuung, einige 50+ in der Startwelt', () => {
    const onsets = W.players.map((p) => p.aging.onset);
    expect(Math.min(...onsets)).toBeLessThan(35);
    expect(Math.max(...onsets)).toBeGreaterThan(43);
    const mean = onsets.reduce((a, b) => a + b, 0) / onsets.length;
    expect(Math.sqrt(onsets.reduce((s, x) => s + (x - mean) ** 2, 0) / onsets.length)).toBeGreaterThan(2.5);
    expect(W.players.filter((p) => p.age >= 50).length).toBeGreaterThanOrEqual(5);
  });
  it('Auswahleffekt: Spieler ab 45 haben im Schnitt ein späteres Profil als junge', () => {
    const avg = (f) => { const x = W.players.filter(f); return x.reduce((a, p) => a + p.aging.onset, 0) / x.length; };
    expect(avg((p) => p.age >= 45)).toBeGreaterThan(avg((p) => p.age < 30) + 1.5);
  });
  it('Vorgeschichte füllt die Rangliste: 104 Wochen Preisgeld', () => {
    expect(W.ledger).toHaveLength(RANKING_WEEKS);
    expect(W.ledger[0].week).toBe(-RANKING_WEEKS);
    expect(W.ledger.at(-1).week).toBe(-1);
    expect(W.week).toBe(0);
  });
});

describe('Turnier (Pro Open)', () => {
  const rng = createRng(9);
  const { entry, result } = playEvent(W.players, W.ledger, 0, rng);
  it('128 verschiedene Teilnehmer, 7 Runden, 127 Spiele', () => {
    expect(new Set(result.field).size).toBe(FIELD);
    expect(result.rounds).toHaveLength(7);
    expect(result.rounds.map((r) => r.matches.length)).toEqual([64, 32, 16, 8, 4, 2, 1]);
  });
  it('Preisgeld: Summe konstant, ein Sieger, jeder Teilnehmer bekommt etwas', () => {
    expect(Object.values(entry.prizes).reduce((a, b) => a + b, 0)).toBe(PRIZE_TOTAL);
    expect(Object.keys(entry.prizes)).toHaveLength(FIELD);
    expect(Object.values(entry.prizes).filter((x) => x === PRIZES.at(-1))).toHaveLength(1);
    expect(entry.prizes[result.winner]).toBe(PRIZES.at(-1));
    expect(entry.prizes[result.finalist]).toBe(PRIZES.at(-2));
  });
  it('Ergebnisse folgen dem Baum: Sieger jedes Spiels spielt in der nächsten Runde', () => {
    for (let r = 0; r < 6; r++) {
      const next = new Set(result.rounds[r + 1].matches.flatMap((m) => [m.a, m.b]));
      for (const m of result.rounds[r].matches) expect(next.has(m.winner)).toBe(true);
      expect(next.size).toBe(result.rounds[r].matches.length);
    }
  });
  it('Setzung: Setzplätze 1–16 treffen frühestens im Achtelfinale aufeinander', () => {
    const order = seedOrder(128);
    expect(order.slice(0, 2)).toEqual([1, 128]);
    const pos = new Map(order.map((s, i) => [s, i]));
    const section = (s) => Math.floor(pos.get(s) / 8); // 8er-Abschnitte = Spieler der ersten 3 Runden
    const sections = new Set(Array.from({ length: SEEDED }, (_, i) => section(i + 1)));
    expect(sections.size).toBe(SEEDED);
    expect(Math.floor(pos.get(1) / 64)).not.toBe(Math.floor(pos.get(2) / 64)); // 1 und 2 in verschiedenen Hälften
    expect(Math.floor(pos.get(3) / 32)).not.toBe(Math.floor(pos.get(1) / 32));
  });
  it('Verletzte starten nicht', () => {
    const hurt = W.players.map((p, i) => (i < 40 ? { ...p, injuredWeeks: 3 } : p));
    const hurtIds = new Set(hurt.slice(0, 40).map((p) => p.id));
    const r = playEvent(hurt, W.ledger, 0, createRng(2)).result;
    for (const id of r.field) expect(hurtIds.has(id)).toBe(false);
  });
  it('Stärkere gewinnen öfter: Top-64 stellen im Schnitt die meisten Sieger (60 Wochen)', () => {
    let top = 0;
    let n = 0;
    const table = rankTable(W.players, W.ledger, 0);
    const topIds = new Set(table.slice(0, 64).map((r) => r.id));
    for (let i = 0; i < 40; i++) { const r = playEvent(W.players, W.ledger, 0, createRng(100 + i)).result; n++; if (topIds.has(r.winner)) top++; }
    expect(top / n).toBeGreaterThan(0.6);
  });
});

describe('Rangliste', () => {
  it('sortiert nach Preisgeld im 24-Monats-Fenster; Gleichstand nach Stärke', () => {
    const t = rankTable(W.players, W.ledger, 0);
    for (let i = 1; i < t.length; i++) expect(t[i - 1].money).toBeGreaterThanOrEqual(t[i].money);
    expect(t.map((r) => r.rank)).toEqual(t.map((_, i) => i + 1));
    expect(t.filter((r) => r.tourCard)).toHaveLength(TOUR_CARDS);
  });
  it('Fenster: Preisgeld älter als 104 Wochen verfällt', () => {
    const ledger = [{ week: 1, prizes: { a: 100 } }, { week: 50, prizes: { a: 10 } }];
    expect(moneyTable(ledger, 60).get('a')).toBe(110);
    expect(moneyTable(ledger, 105).get('a')).toBe(10); // Woche 1 liegt nicht mehr in (1, 105]
    expect(moneyTable(ledger, 154).get('a')).toBeUndefined();
    expect(moneyTable(ledger, 20).get('a')).toBe(100); // Woche 50 liegt in der Zukunft
  });
  it('Rangliste und Spielstärke hängen stark zusammen (Rangkorrelation > 0,6)', () => {
    const t = rankTable(W.players, W.ledger, 0);
    const byStrength = [...W.players].sort((a, b) => overall(b.ratings) - overall(a.ratings)).map((p) => p.id);
    const sRank = new Map(byStrength.map((id, i) => [id, i + 1]));
    const n = t.length;
    const d2 = t.reduce((s, r) => s + (r.rank - sRank.get(r.id)) ** 2, 0);
    const rho = 1 - (6 * d2) / (n * (n * n - 1));
    expect(rho).toBeGreaterThan(0.6);
  });
  it('strengthRank: 1 = stärkster, unter dem Pool = letzter Platz + 1', () => {
    const best = [...W.players].sort((a, b) => overall(b.ratings) - overall(a.ratings))[0];
    expect(strengthRank(W.players, best.ratings)).toBe(1);
    expect(strengthRank(W.players, { scoring: 100, doubles: 100, consistency: 100, mental: 100 })).toBe(1);
    expect(strengthRank(W.players, { scoring: 1, doubles: 1, consistency: 1, mental: 1 })).toBe(W.players.length + 1);
  });
});

describe('Karriereende (retireChance)', () => {
  it('unter 33 nie, ab MAX_AGE immer, nie über 60 %', () => {
    for (const rank of [1, 50, 128, 300]) { expect(retireChance(32, rank)).toBe(0); expect(retireChance(MAX_AGE, rank)).toBe(1); }
    for (let age = 33; age < MAX_AGE; age++) for (const rank of [1, 100, 480]) expect(retireChance(age, rank)).toBeLessThanOrEqual(0.6);
  });
  it('Leistung zählt: wer vorne mithält, hört seltener auf – auch mit 50', () => {
    expect(retireChance(50, 5)).toBeLessThan(retireChance(40, 400)); // Spitzenspieler mit 50 vor Abgehängtem mit 40
    for (const age of [35, 45, 55]) expect(retireChance(age, 10)).toBeLessThan(retireChance(age, 60));
    for (const age of [35, 45, 55]) expect(retireChance(age, 60)).toBeLessThan(retireChance(age, 120));
    for (const age of [35, 45, 55]) expect(retireChance(age, 120)).toBeLessThan(retireChance(age, 400));
  });
  it('Alter verschärft: bei gleichem Rang steigt die Chance mit dem Alter', () => {
    for (const rank of [10, 100, 400]) { let prev = 0; for (let a = 33; a <= 65; a++) { const c = retireChance(a, rank); expect(c).toBeGreaterThanOrEqual(prev); prev = c; } }
  });
  it('Spitzenspieler mit 55 hören pro Jahr mit unter 5 % auf', () => {
    expect(retireChance(55, 10)).toBeLessThan(0.05);
  });
});

describe('Wochenablauf', () => {
  it('stepWorld ist rein, deterministisch und JSON-fest (Zwischenspeichern ändert nichts)', () => {
    const snap = JSON.stringify(W);
    let a = W;
    let b = W;
    for (let i = 0; i < 6; i++) { a = stepWorld(a).world; b = stepWorld(JSON.parse(JSON.stringify(b))).world; }
    expect(JSON.stringify(W)).toBe(snap);
    expect(b).toEqual(a);
    expect(a.week).toBe(6);
  });
  it('Ledger bleibt auf 104 Wochen begrenzt; Altersschritt 1/52', () => {
    let w = W;
    for (let i = 0; i < 110; i++) w = stepWorld(w).world;
    expect(w.ledger).toHaveLength(RANKING_WEEKS);
    expect(w.ledger.at(-1).week).toBe(109);
    expect(w.ledger[0].week).toBe(6);
  });
});

describe('Langzeit: 10 Jahre Welt', () => {
  let w;
  let prodigyNews = 0;
  const topByYear = [];
  let maxOldTour = 0;
  beforeAll(() => {
    w = createWorld({ seed: 21 });
    for (let y = 0; y < 10; y++) {
      for (let i = 0; i < 52; i++) { const r = stepWorld(w); w = r.world; prodigyNews += r.news.filter((n) => n.text.includes('Wunderkind')).length; }
      const ov = w.players.map((p) => overall(p.ratings)).sort((a, b) => b - a);
      topByYear.push(ov.slice(0, 20).reduce((a, b) => a + b, 0) / 20);
      const byId = new Map(w.players.map((p) => [p.id, p]));
      const old = rankTable(w.players, w.ledger, w.week).slice(0, TOUR_CARDS).filter((r) => byId.get(r.id).age >= 50).length;
      maxOldTour = Math.max(maxOldTour, old);
    }
  }, 60000);
  it('Poolgröße bleibt konstant, IDs/Namen bleiben eindeutig, niemand ist älter als das Höchstalter', () => {
    expect(w.players).toHaveLength(480);
    expect(new Set(w.players.map((p) => p.id)).size).toBe(480);
    expect(new Set(w.players.map((p) => p.name)).size).toBe(480);
    for (const p of w.players) expect(p.age).toBeLessThanOrEqual(MAX_AGE + 1);
  });
  it('Karriereenden: es gibt viele, Rentner sind mindestens 33, Pool altert nicht weg', () => {
    expect(w.retired.length).toBeGreaterThan(80);
    for (const r of w.retired) expect(r.age).toBeGreaterThanOrEqual(33);
    const avgAge = w.players.reduce((s, p) => s + p.age, 0) / w.players.length;
    expect(avgAge).toBeGreaterThan(24);
    expect(avgAge).toBeLessThan(34);
  });
  it('Dauerbrenner: Spieler über 50 gibt es, und zeitweise gehören welche zu den Top 128', () => {
    expect(maxOldTour).toBeGreaterThanOrEqual(1);
    expect(Math.max(...w.retired.map((r) => r.age))).toBeGreaterThanOrEqual(48);
  });
  it('Nachwuchs hält die Spitze stabil (Top-20-Schnitt bleibt über 84)', () => {
    for (const v of topByYear) expect(v).toBeGreaterThan(84);
  });
  it('Historie: ein Eintrag je Jahr mit Nummer 1; Nachrichten begrenzt', () => {
    expect(w.history).toHaveLength(10);
    expect(w.history.map((h) => h.year)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const h of w.history) expect(h.number1.money).toBeGreaterThan(0);
    expect(w.news.length).toBeLessThanOrEqual(80);
    expect(prodigyNews).toBeLessThan(8); // Wunderkinder bleiben Ausnahmen
  });
  it('Nachwuchs ist 16–18 und startet schwächer als die Spitze', () => {
    const young = w.players.filter((p) => p.age < 17.5);
    expect(young.length).toBeGreaterThan(5);
    const top20 = [...w.players].sort((a, b) => overall(b.ratings) - overall(a.ratings)).slice(0, 20);
    const strongYoung = young.filter((p) => overall(p.ratings) > overall(top20[19].ratings));
    expect(strongYoung.length).toBeLessThanOrEqual(2);
  });
});

describe('Brücke zur Entwicklung (Phase 2)', () => {
  it('Wunderkind: mit 17 unter den 50 Stärksten der Welt, mit 19 unter den Top 12; normales Talent mit 18 weit hinten', () => {
    for (let seed = 1; seed <= 12; seed++) {
      let c = createCareer({ seed, archetype: 'prodigy' });
      expect(strengthRank(W.players, c.player.ratings)).toBeLessThanOrEqual(50); // gemessen über 3 Welten × 30 Seeds: max. 46
      for (let i = 0; i < 104; i++) c = playWeek(c).career;
      expect(strengthRank(W.players, c.player.ratings)).toBeLessThanOrEqual(12); // gemessen: max. 12
      expect(strengthRank(W.players, createCareer({ seed, archetype: 'normal' }).player.ratings)).toBeGreaterThan(300);
    }
  });
});
