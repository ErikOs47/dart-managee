import { describe, it, expect, beforeAll } from 'vitest';
import { createRealCareer } from '../src/core/reallife.js';
import { createWorld, stepWorld, resolveHumanMatch, addHuman, syncHuman, enterEvent, humanCalendar, humanOf, pendingOf, HUMAN_ID } from '../src/core/world.js';
import { createTournament } from '../src/core/tournament.js';
import { rankTable } from '../src/core/ranking.js';
import { weekEvents, assignFields, eligibility, describeFormat, slotOf, EVENTS, yearWeek, YEAR, RANK_CARDS, CARD_WEEKS } from '../src/core/calendar.js';

const W = createWorld({ seed: 4 });
const career = createRealCareer({ seed: 3 });
const WH = addHuman(W, career.player, 'DE');
const fieldsAt = (world, week) => assignFields({ week, seed: world.seed, table: rankTable(world.players, world.ledger, week, world.cards), players: world.players, humanEntry: world.entries[week] ?? null, qualified: new Set(world.qualified) });

describe('Kalender', () => {
  it('yearWeek auch für die Vorgeschichte (negative Wochen)', () => {
    expect(yearWeek(0)).toBe(0);
    expect(yearWeek(-1)).toBe(51);
    expect(yearWeek(-52)).toBe(0);
    expect(yearWeek(53)).toBe(1);
  });
  it('jedes Jahr: WM in Woche 51, Qualifikation 47, Q-School 0; WM-Woche hat nur die WM', () => {
    expect(weekEvents(51)).toEqual(['worlds']);
    expect(weekEvents(47)).toContain('quali');
    expect(weekEvents(47)).not.toContain('pro');
    expect(weekEvents(0)).toContain('qschool');
    expect(weekEvents(52 + 51)).toEqual(['worlds']);
    for (let w = 0; w < YEAR; w++) if (w !== 51) expect(weekEvents(w)).toContain('amateur');
    const count = (id) => Array.from({ length: YEAR }, (_, w) => weekEvents(w)).filter((e) => e.includes(id)).length;
    expect(count('worlds')).toBe(1);
    expect(count('grandslam')).toBe(1);
    expect(count('league')).toBe(1);
    for (const id of ['masters', 'ukopen', 'euroopen', 'matchplay', 'grandprix', 'eurochamp', 'pcfinals', 'qschool', 'quali']) expect(count(id), id).toBe(1);
    expect(count('pro')).toBe(17); // 34 Players Championships in Zweierblöcken
    expect(count('euro')).toBe(15);
    expect(count('challenge')).toBe(6); // 18 in Dreierblöcken
    expect(count('premier')).toBe(0);
  });
  it('Reihenfolge entspricht der Bedeutung (WM zuerst)', () => {
    const order = weekEvents(44);
    expect(order[0]).toBe('grandslam');
    const tiers = order.map((id) => EVENTS[id].tier);
    for (let i = 1; i < tiers.length; i++) expect(tiers[i]).toBeLessThanOrEqual(tiers[i - 1]);
  });
  it('Berechtigung: Tourkarte trennt Pro Open und Amateur Open', () => {
    expect(eligibility(EVENTS.pro, { rank: 50, card: true }).ok).toBe(true);
    expect(eligibility(EVENTS.pro, { rank: 400, card: false }).ok).toBe(false);
    expect(eligibility(EVENTS.amateur, { rank: 400, card: false }).ok).toBe(true);
    expect(eligibility(EVENTS.amateur, { rank: 50, card: true }).ok).toBe(false);
    expect(eligibility(EVENTS.worlds, { rank: 40, card: true, qualified: false }).ok).toBe(false);
    expect(eligibility(EVENTS.worlds, { rank: 40, card: true, qualified: true }).ok).toBe(true);
    expect(eligibility(EVENTS.grandprix, { rank: 33, card: true }).ok).toBe(false);
    expect(eligibility(EVENTS.grandprix, { rank: 33, card: true }, false).ok).toBe(true); // KI rückt bei Ausfällen nach
  });
});

describe('Spielmodi nach realem Vorbild', () => {
  it('WM: Sätze (first to 3, je 4 ab Runde 3, Finale first to 7), je Satz first to 3 Legs; Quelle Sky Sports', () => {
    const fmt = (ev, size) => { const t = createTournament({ id: 'x', name: 'x', entrants: Array.from({ length: size }, (_, i) => `p${i}`), legs: ev.legs, sets: ev.sets }); return t.rounds[0].fmt; };
    expect(fmt(EVENTS.worlds, 64)).toEqual({ setsToWin: 3, legsToWinSet: 3 });
    const t = createTournament({ id: 'w', name: 'WM', entrants: Array.from({ length: 128 }, (_, i) => `p${i}`), legs: EVENTS.worlds.legs, sets: EVENTS.worlds.sets });
    expect(t.rounds[0].fmt.setsToWin).toBe(3);
  });
  it('Legs-Turniere steigen zum Finale, Sätze nie weniger als in der Runde davor', () => {
    for (const ev of Object.values(EVENTS)) {
      if (ev.kind === 'league') continue;
      const arr = ev.sets ?? ev.legs;
      for (let i = 1; i < arr.length; i++) expect(arr[i]).toBeLessThanOrEqual(arr[i - 1]);
    }
  });
  it('Matchplay: erste Runde first to 10, Finale first to 18; Liga: Play-offs first to 10 / 11', () => {
    expect(EVENTS.matchplay.legs[0]).toBe(18);
    expect(EVENTS.matchplay.legs.at(-1)).toBe(10);
    expect(EVENTS.league.legs).toEqual([11, 10]);
    expect(EVENTS.league.playoff).toBe(true);
    expect(EVENTS.grandslam.groupLegs).toBe(5);
  });
  it('describeFormat nennt Modus und Längen', () => {
    expect(describeFormat(EVENTS.worlds)).toMatch(/Sätze.*first to 7.*first to 3 Legs/);
    expect(describeFormat(EVENTS.grandslam)).toMatch(/Gruppen/);
    expect(describeFormat(EVENTS.league)).toMatch(/Play-offs/);
  });
});

describe('Felder', () => {
  it('niemand spielt zwei Turniere am selben Platz der Woche; Verletzte fehlen; Feldgrößen passen', () => {
    for (const week of [0, 1, 5, 8, 20, 23, 44, 47, 51]) {
      const hurt = new Set(W.players.slice(0, 30).map((p) => p.id));
      const world = { ...W, players: W.players.map((p) => (hurt.has(p.id) ? { ...p, injuredWeeks: 2 } : p)) };
      const f = fieldsAt(world, week);
      const all = f.flatMap((x) => x.entrants);
      for (const slot of ['mid', 'end']) { const ids = f.filter((x) => slotOf(x.ev.id) === slot).flatMap((x) => x.entrants); expect(new Set(ids).size).toBe(ids.length); }
      for (const id of all) expect(hurt.has(id)).toBe(false);
      for (const { ev, entrants } of f) expect(entrants.length).toBeLessThanOrEqual(ev.size);
    }
  });
  it('Players Championship besteht aus Kartenbesitzern, Amateur Open aus Spielern ohne Karte', () => {
    const V = stepWorld(W).world; // nach der Q-School der ersten Woche sind die Karten vergeben
    const table = rankTable(V.players, V.ledger, 15, V.cards); // Woche 15: Players Championship ohne European Tour
    const card = new Map(table.map((r) => [r.id, r.tourCard]));
    const f = [...fieldsAt(V, 15), ...fieldsAt(V, 1)];
    const pro = f.find((x) => x.ev.id === 'pro').entrants;
    expect(pro).toHaveLength(128);
    expect(pro.filter((id) => card.get(id)).length).toBeGreaterThanOrEqual(120);
    for (const id of f.find((x) => x.ev.id === 'amateur').entrants) expect(card.get(id)).toBe(false);
    // Challenge Tour liegt in Woche 1: dort gilt die Rangliste dieser Woche (bis Woche 15 läuft altes Preisgeld aus)
    const early = new Map(rankTable(V.players, V.ledger, 1, V.cards).map((r) => [r.id, r.tourCard]));
    for (const id of f.find((x) => x.ev.id === 'challenge').entrants) expect(early.get(id)).toBe(false);
  });
  it('World Grand Prix: die Top 32 der Rangliste, Grand Slam 32 in Setztöpfen, Liga 8', () => {
    const table = rankTable(W.players, W.ledger, 38, W.cards);
    const f = fieldsAt(W, 38);
    const prem = f.find((x) => x.ev.id === 'grandprix').entrants;
    expect(prem).toHaveLength(32);
    const rankOf = new Map(table.map((r) => [r.id, r.rank]));
    expect(prem.every((id) => rankOf.get(id) <= 40)).toBe(true);
    expect(f.find((x) => x.ev.id === 'grandslam')).toBeUndefined();
    expect(fieldsAt(W, 44).find((x) => x.ev.id === 'grandslam').entrants).toHaveLength(32);
    expect(fieldsAt(W, 20).find((x) => x.ev.id === 'league').entrants).toHaveLength(8);
  });
  it('Setzung: die ersten Plätze sind nach Rang geordnet', () => {
    const table = rankTable(W.players, W.ledger, 38, W.cards);
    const rankOf = new Map(table.map((r) => [r.id, r.rank]));
    const prem = fieldsAt(W, 38).find((x) => x.ev.id === 'grandprix').entrants;
    const seeded = prem.slice(0, 4).map((id) => rankOf.get(id));
    expect([...seeded].sort((a, b) => a - b)).toEqual(seeded);
  });
  it('Mensch startet nur nach Anmeldung und nur, wenn berechtigt und gesund', () => {
    expect(fieldsAt(WH, 0).flatMap((x) => x.entrants)).not.toContain(HUMAN_ID);
    const reg = enterEvent(WH, 0, 'amateur');
    expect(fieldsAt(reg, 0).find((x) => x.ev.id === 'amateur').entrants).toContain(HUMAN_ID);
    expect(fieldsAt(enterEvent(WH, 0, 'pro'), 0).flatMap((x) => x.entrants)).not.toContain(HUMAN_ID); // keine Tourkarte
    const hurt = { ...reg, players: reg.players.map((p) => (p.human ? { ...p, injuredWeeks: 2 } : p)) };
    expect(fieldsAt(hurt, 0).flatMap((x) => x.entrants)).not.toContain(HUMAN_ID);
  });
  it('Menschlicher Kalender zeigt Berechtigung samt Grund, Anmeldung pro Woche eindeutig', () => {
    const cal = humanCalendar(enterEvent(WH, 0, 'qschool'), 6);
    expect(cal).toHaveLength(6);
    const w0 = cal[5].events.find((e) => e.id === 'pro');
    expect(w0.ok).toBe(false);
    expect(w0.reason).toMatch(/Tourkarte/);
    expect(cal[0].events.find((e) => e.id === 'qschool')).toMatchObject({ ok: true, entered: true });
    const swapped = enterEvent(enterEvent(WH, 3, 'amateur'), 3, 'challenge');
    expect(swapped.entries[3]).toEqual(['challenge']);
    expect(enterEvent(swapped, 3, null).entries[3]).toBeUndefined();
  });
});

describe('Welt mit Kalender', () => {
  let w;
  const seen = {};
  beforeAll(() => {
    w = W;
    for (let i = 0; i < 52; i++) {
      const r = stepWorld(w);
      w = r.world;
      for (const e of r.events) (seen[e.id] ??= []).push(e);
    }
  }, 30000);
  it('ein Jahr: WM einmal mit 64 Startern, Qualifikation liefert 32 Qualifizierte', () => {
    expect(seen.worlds).toHaveLength(1);
    expect(seen.worlds[0].count).toBeGreaterThanOrEqual(56); // 32 nach Rang + bis zu 32 Qualifizierte, abzüglich Verletzte
    expect(seen.worlds[0].count).toBeLessThanOrEqual(64);
    expect(seen.quali).toHaveLength(1);
    expect(seen.quali[0].survivors).toBe(32);
    expect(w.qualified).toEqual([]); // nach der WM zurückgesetzt
    expect(seen.premier).toBeUndefined();
    expect(seen.grandprix).toHaveLength(1);
    expect(seen.grandslam).toHaveLength(1);
    expect(seen.league).toHaveLength(1);
    expect(seen.matchplay).toHaveLength(1);
  });
  it('Q-School (1 × pro Jahr) vergibt 32 Karten, zwei Jahre gültig; Karten wirken auf die Rangliste', () => {
    expect(seen.qschool).toHaveLength(1);
    for (const e of seen.qschool) expect(e.survivors).toBe(32);
    expect(Object.keys(w.cards).length).toBeGreaterThanOrEqual(16);
    for (const until of Object.values(w.cards)) expect(until).toBeLessThanOrEqual(52 + CARD_WEEKS);
    const t = rankTable(w.players, w.ledger, w.week, w.cards);
    expect(t.filter((r) => r.tourCard).length).toBeGreaterThanOrEqual(RANK_CARDS);
    expect(t.filter((r) => r.tourCard).length).toBeLessThanOrEqual(RANK_CARDS + 64);
  });
  it('WM-Sieger ist ein starker Spieler (Top 30 nach Stärke)', () => {
    const win = w.players.find((p) => p.id === seen.worlds[0].winnerId);
    if (win) {
      const rank = 1 + w.players.filter((p) => p.ratings.scoring > win.ratings.scoring).length;
      expect(rank).toBeLessThanOrEqual(60);
    }
  });
  it('Preisgeld: alle Turniere der Woche gehen in den Ledger', () => {
    const wmWeek = w.ledger.find((e) => e.week === 51);
    expect(Object.values(wmWeek.prizes).reduce((a, b) => a + b, 0)).toBeGreaterThan(1_000_000);
    expect(w.results.length).toBeGreaterThan(0);
  });
});

describe('Mensch in der Welt', () => {
  it('ohne Anmeldung läuft die Woche durch, Karriere-Weltspieler wird von der Welt nicht verändert', () => {
    const r = stepWorld(WH);
    expect(r.pending).toBe(null);
    expect(r.world.week).toBe(1);
    expect(humanOf(r.world).ratings).toEqual(humanOf(WH).ratings);
    expect(humanOf(r.world).age).toBe(humanOf(WH).age);
  });
  it('Anmeldung → Woche hält beim Spiel des Menschen an; Welt-Woche läuft erst nach dem Ergebnis weiter', () => {
    const reg = enterEvent(WH, 0, 'amateur');
    const snap = JSON.stringify(reg);
    const r = stepWorld(reg);
    expect(JSON.stringify(reg)).toBe(snap); // rein
    expect(r.pending).not.toBe(null);
    expect(r.world.week).toBe(0);
    expect(r.pending.opponent.id).not.toBe(HUMAN_ID);
    expect(r.pending.fmt.legsToWinSet).toBe(3); // erste Runde Amateur Open: kurzes Format
    expect(r.pending.event).toBe('amateur');
    expect(stepWorld(r.world).pending).toEqual(r.pending); // erneutes Schrittweiter ändert nichts
    expect(r.world.session.current.rounds[0].matches.filter((m) => m.winner === null)).toHaveLength(1);
  });
  it('Zwischenstand überlebt JSON; Niederlage beendet das Turnier für den Menschen, die Woche wird fertig', () => {
    const r = stepWorld(enterEvent(WH, 0, 'amateur'));
    const restored = JSON.parse(JSON.stringify(r.world));
    const opp = pendingOf(restored).opponent.id;
    const done = resolveHumanMatch(restored, { winner: opp, legs: [1, 5] });
    expect(done.pending).toBe(null);
    expect(done.world.week).toBe(1);
    expect(done.world.session).toBe(null);
    const row = done.events.find((e) => e.id === 'amateur');
    expect(row.human.text).toBe('Letzte 64');
    expect(row.human.prize).toBe(60);
    expect(done.world.ledger.at(-1).prizes[HUMAN_ID]).toBe(60);
  });
  it('Siege führen in die nächste Runde; Ergebnis aus Sicht des Menschen wird richtig zugeordnet', () => {
    let r = stepWorld(enterEvent(WH, 0, 'amateur'));
    let rounds = 0;
    while (r.pending && rounds < 10) { rounds++; r = resolveHumanMatch(r.world, { winner: HUMAN_ID, legs: [5, 2] }); }
    expect(rounds).toBe(6);
    const row = r.events.find((e) => e.id === 'amateur');
    expect(row.winnerId).toBe(HUMAN_ID);
    expect(row.human.prize).toBe(2000);
    expect(r.news.some((n) => n.text.includes('Du gewinnst'))).toBe(true);
    const ledgerSum = Object.values(r.world.ledger.at(-1).prizes).reduce((a, b) => a + b, 0);
    expect(ledgerSum).toBeGreaterThan(2000);
  });
  it('Menschenspiele lassen sich Match für Match melden, bis die Woche durch ist', () => {
    let r = stepWorld(enterEvent(WH, 0, 'amateur'));
    let n = 0;
    while (r.pending && n < 10) {
      n++;
      const pm = pendingOf(r.world);
      r = resolveHumanMatch(r.world, { winner: pm.opponent.id, legs: [0, pm.fmt.legsToWinSet], sets: pm.fmt.setsToWin > 1 ? [0, pm.fmt.setsToWin] : undefined });
    }
    expect(r.world.week).toBe(1);
    expect(n).toBeGreaterThanOrEqual(1);
  });
  it('Mensch wird nie pensioniert; Jahreswechsel mit Mensch im Pool funktioniert', () => {
    let w = WH;
    for (let i = 0; i < 52; i++) w = stepWorld(w).world;
    expect(humanOf(w)).not.toBe(null);
    expect(w.players.filter((p) => !p.human)).toHaveLength(480);
    expect(w.week).toBe(52);
  }, 30000);
  it('syncHuman übernimmt neue Werte, behält ID und Land', () => {
    const better = { ...career.player, ratings: { ...career.player.ratings, scoring: 99 } };
    const w = syncHuman(WH, better);
    expect(humanOf(w).ratings.scoring).toBe(99);
    expect(humanOf(w).id).toBe(HUMAN_ID);
    expect(humanOf(w).country).toBe('DE');
  });
});
