// Weltstatistik: Turniersieger über die Jahre, Titel, Karrieregewinn, Saisonrennen, Spielerprofile. Reine Logik.
// Quelle: world.winners (Sieger der Turniere ab Profi-Stufe, ab Beginn der Aufzeichnung), world.earn, world.ledger, world.history.
import { EVENTS, YEAR } from './calendar.js';
import { rankTable } from './ranking.js';
import { overall } from './player.js';

export const yearOf = (week) => Math.floor(week / YEAR) + 1;
/** Turniere mit Siegerliste; abgeschaffte nur, wenn die Welt noch Sieger davon kennt. */
export const winnerEvents = (world = null) => Object.values(EVENTS).filter((e) => e.tier >= 2 && (!e.old || world?.winners?.some((x) => x.e === e.id))).sort((a, b) => b.tier - a.tier).map((e) => ({ id: e.id, name: e.name, tier: e.tier }));

/** Sieger eines Turniers über die Jahre, neueste zuerst. Mehrere Austragungen im Jahr stehen einzeln. */
export function winnersOf(world, evId, limit = 60) {
  return (world.winners ?? []).filter((x) => x.e === evId).map((x) => ({ year: yearOf(x.w), week: x.w, id: x.id, name: x.n })).reverse().slice(0, limit);
}

/** Titel je Spieler: [{ id, name, titles, majors, worlds, byEvent }], meiste Titel zuerst (Majors, dann Gesamtzahl). */
export function titleTable(world, limit = 20) {
  const by = new Map();
  for (const x of world.winners ?? []) {
    const e = by.get(x.id) ?? { id: x.id, name: x.n, titles: 0, majors: 0, worlds: 0, byEvent: {} };
    e.name = x.n;
    e.titles++;
    if ((EVENTS[x.e]?.tier ?? 0) >= 4) e.majors++;
    if (x.e === 'worlds') e.worlds++;
    e.byEvent[x.e] = (e.byEvent[x.e] ?? 0) + 1;
    by.set(x.id, e);
  }
  return [...by.values()].sort((a, b) => b.titles - a.titles || b.majors - a.majors || (a.name < b.name ? -1 : 1)).slice(0, limit);
}

/** Karrieregewinn seit Beginn der Aufzeichnung. */
export function earnTable(world, limit = 20) {
  const names = new Map([...world.players.map((p) => [p.id, p.name]), ...world.retired.map((r) => [r.id, `${r.name} (a. D.)`])]);
  return Object.entries(world.earn ?? {}).map(([id, money]) => ({ id, name: names.get(id) ?? id, money })).sort((a, b) => b.money - a.money).slice(0, limit);
}

/** Rennen der laufenden Saison: Preisgeld, das für die Rangliste zählt, seit Jahresbeginn. */
export function seasonRace(world, limit = 20) {
  const start = Math.floor(world.week / YEAR) * YEAR;
  const money = new Map();
  for (const e of world.ledger) if (e.week >= start) for (const [id, a] of Object.entries(e.prizes)) money.set(id, (money.get(id) ?? 0) + a);
  const byId = new Map(world.players.map((p) => [p.id, p]));
  return [...money.entries()].filter(([id]) => byId.has(id)).map(([id, m]) => ({ id, name: byId.get(id).name, money: m })).sort((a, b) => b.money - a.money).slice(0, limit)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Profil eines aktiven Spielers (null, wenn nicht aktiv). */
export function profile(world, id) {
  const p = world.players.find((x) => x.id === id);
  if (!p) return null;
  const table = rankTable(world.players, world.ledger, world.week, world.cards);
  const row = table.find((r) => r.id === id);
  const t = titleTable(world, 9999).find((x) => x.id === id);
  return { player: p, rank: row.rank, money: row.money, tourCard: row.tourCard, earn: world.earn?.[id] ?? 0, ovr: overall(p.ratings), titles: t?.titles ?? 0, majors: t?.majors ?? 0, byEvent: t?.byEvent ?? {} };
}

/** Kennzahlen des Spielerfelds: Alter, Länder, Stärkste, Jüngste/Älteste. */
export function fieldStats(world) {
  const ps = world.players.filter((p) => !p.human);
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const byAge = [...ps].sort((a, b) => a.age - b.age);
  const table = rankTable(world.players, world.ledger, world.week, world.cards);
  const top128 = new Set(table.slice(0, 128).map((r) => r.id));
  const countries = new Map();
  for (const p of ps) if (top128.has(p.id)) countries.set(p.country, (countries.get(p.country) ?? 0) + 1);
  return {
    count: ps.length, meanAge: mean(ps.map((p) => p.age)), meanOvr: mean(ps.map((p) => overall(p.ratings))),
    youngest: byAge.slice(0, 5), oldest: byAge.slice(-5).reverse(),
    strongest: [...ps].sort((a, b) => overall(b.ratings) - overall(a.ratings)).slice(0, 5),
    countries: [...countries.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}
