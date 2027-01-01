// Pub-Liga: Ligabetrieb neben den Turnieren. Fünf Klassen zu acht Spielern, Hin- und Rückrunde, Auf- und Abstieg.
// Reine Logik: Der Zustand ist JSON und liegt in der Karriere (career.liga). Die Liga ist unabhängig von Weltrangliste und
// Turnierkalender: Ein Spieltag und ein Turnier passen in dieselbe Woche. Du wirfst deine Spiele selbst, alle anderen
// Spiele werden ergebnisbasiert gerechnet (quicksim.js), auch in den anderen Klassen.
import { createRng } from './rng.js';
import { quickMatch } from './quicksim.js';
import { COUNTRIES } from './names.js';
import { finOf } from './economy.js';
import { SCALES, DEFAULT_SCALE } from './scale.js';
import { HUMAN_ID } from './world.js';

export const LIGA_NAME = 'Pub-Liga';
/** Klassen von unten nach oben. mean: mittlere Stärke (0–100), legs: Gewinnlegs, prizes: Platz 1–3 (Modellwerte), rep: Ruf für den Titel. */
export const DIVISIONS = [
  { id: 'kneipe', name: 'Kneipenliga', mean: 30, legs: 3, prizes: [150, 80, 40], rep: 0.5 },
  { id: 'kreis', name: 'Kreisliga', mean: 40, legs: 3, prizes: [300, 150, 80], rep: 1 },
  { id: 'bezirk', name: 'Bezirksliga', mean: 50, legs: 4, prizes: [600, 300, 150], rep: 1.5 },
  { id: 'land', name: 'Landesliga', mean: 60, legs: 4, prizes: [1200, 600, 300], rep: 2.5 },
  { id: 'bund', name: 'Bundesliga', mean: 70, legs: 5, prizes: [2500, 1200, 600], rep: 4 },
];
export const TEAMS = 8;
export const UP = 2;      // Aufsteiger je Klasse
export const DOWN = 2;    // Absteiger je Klasse
/** Spielwochen ab Saisonstart: zwei Spieltage, dann eine Woche Pause. */
export const OFFSETS = [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15, 16, 18, 19];
export const SPAN = 24;   // Wochen von Saisonstart zu Saisonstart
const REF = 42;           // Stärke, die auf deinem Startniveau liegt: In der Kneipenliga bist du Favorit, in der Kreisliga auf Augenhöhe
const ATTRS = ['scoring', 'doubles', 'checkout'];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- Spieler ---------------------------------------------------------------------

const FIRST = ['Bernd', 'Uwe', 'Manni', 'Kalle', 'Torsten', 'Sabine', 'Heiko', 'Jürgen', 'Anke', 'Ralf', 'Dennis', 'Kevin', 'Steffi', 'Olli', 'Micha', 'Ulli', 'Petra', 'Sven', 'Marco', 'Nadine', 'Holger', 'Detlef', 'Jens', 'Basti', 'Tanja', 'Rico', 'Günni', 'Frank', 'Mehmet', 'Ayhan', 'Goran', 'Paolo'];
const NICK = ['Zapfhahn', 'Kurzer', 'Schnauzer', 'Kante', 'Bolzen', 'Käpt’n', 'Flipper', 'Latte', 'Turbo', 'Deckel', 'Der Maurer', 'Frikadelle', 'Linkshand', 'Kette', 'Pils', 'Der Schweiger', 'Doppel-Eins', 'Eisen', 'Hektik', 'Schlappen', 'Der Förster', 'Korn', 'Nachschlag', 'Lunte'];
const PUBS = ['Zum Anker', 'Goldener Hirsch', 'Bei Gitti', 'Zur Post', 'Alte Schmiede', 'Eck-Stübchen', 'Zum Schwan', 'Die Tränke', 'Bahnhofsklause', 'Zum Zapfer', 'Blaue Laterne', 'Kutscherstube', 'Zur Linde', 'Der Keller', 'Sportklause', 'Zum Bären', 'Hafenkante', 'Zur Mühle', 'Letzte Runde', 'Die Theke'];
const FAV = [16, 16, 20, 20, 8, 10, 18, 12];
const SYL = COUNTRIES.find((c) => c.code === 'DE').syl;

function makePlayer(liga, rng, mean) {
  const taken = new Set(Object.values(liga.players).map((p) => p.name));
  const pick = (a) => a[rng.int(a.length)];
  let name;
  for (let i = 0; i < 60; i++) {
    const nick = rng.next() < 0.45 ? ` „${pick(NICK)}“` : '';
    name = `${pick(FIRST)}${nick} ${pick(SYL[0])}${pick(SYL[1])}`;
    if (!taken.has(name)) break;
  }
  const base = mean + rng.gauss() * 4;
  const r = (v, sd) => Math.round(clamp(v + rng.gauss() * sd, 8, 92) * 10) / 10;
  const scoring = r(base, 2.5);
  const doubles = r(base, 4);
  return {
    id: `l${liga.nextId++}`, name, pub: pick(PUBS),
    ratings: { scoring, doubles, checkout: r((scoring + doubles) / 2, 3), consistency: r(55, 10), mental: r(50, 12), stamina: r(50, 10) },
    style: { scoringTarget: rng.next() < 0.8 ? 20 : 19, favDouble: pick(FAV), aggression: Math.round((0.3 + rng.next() * 0.7) * 100) / 100 },
  };
}

/** Wie in scale.js, aber um den Liga-Bezugspunkt: Abstand zu deinem Startniveau, je nach Weltstärke gestaucht. */
export function ligaPlayer(p, career) {
  const sc = career.scale ?? { id: DEFAULT_SCALE, base: career.player.ratings };
  const k = SCALES[sc.id]?.k ?? 1;
  if (k >= 1) return p;
  const ratings = { ...p.ratings };
  for (const a of ATTRS) ratings[a] = Math.round(clamp(sc.base[a] + k * (ratings[a] - REF), 5, 95) * 10) / 10;
  return { ...p, ratings };
}

// ---- Saison ------------------------------------------------------------------------

const seasonRng = (liga, k) => createRng((liga.seed ^ Math.imul(liga.season + 17, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b)) >>> 0);
const shuffle = (arr, rng) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Paarungen eines Spieltags als Plätze im Feld: [[Heim, Gast], …] (Kreisverfahren, Rückrunde mit getauschtem Heimrecht). */
export function pairings(md, n = TEAMS) {
  const round = md % (n - 1);
  const ring = Array.from({ length: n - 1 }, (_, i) => (i + round) % (n - 1));
  const out = [[n - 1, ring[0]]];
  for (let i = 1; i < n / 2; i++) out.push([ring[i], ring[n - 1 - i]]);
  return out.map(([a, b], i) => ((i === 0 ? round : i) % 2 ? [b, a] : [a, b])).map(([a, b]) => (md >= n - 1 ? [b, a] : [a, b]));
}

/** Neue Liga; du beginnst in der Kneipenliga, der erste Spieltag ist in Woche `start`. */
export function createLiga({ seed = 1, start = 0 } = {}) {
  const liga = { v: 1, seed: (seed ^ 0x11ea) >>> 0, nextId: 1, season: 1, start, off: false, mine: 0, players: {}, divs: [], last: null, history: [] };
  const rng = seasonRng(liga, 99);
  liga.divs = DIVISIONS.map((d, k) => {
    const ids = [];
    while (ids.length < TEAMS - (k === 0 ? 1 : 0)) { const p = makePlayer(liga, rng, d.mean); liga.players[p.id] = p; ids.push(p.id); }
    if (k === 0) ids.push(HUMAN_ID);
    return { ids: shuffle(ids, rng), res: [] };
  });
  return liga;
}

/** Einsteigen oder nach einer Pause zurückkehren (gleiche Klasse, neue Saison ab Woche `start`). */
export function joinLiga(career, start) {
  const old = career.liga;
  const liga = old ? { ...old, off: false, start, season: old.season + 1, divs: old.divs.map((d) => ({ ...d, res: [] })) } : createLiga({ seed: career.seed, start });
  return { ...career, liga };
}
/** Aussteigen: Die laufende Saison verfällt, Klasse und Bilanz bleiben. */
export const leaveLiga = (career) => ({ ...career, liga: { ...career.liga, off: true } });

export const active = (liga) => !!liga && !liga.off;
export const weekOf = (liga, md) => liga.start + OFFSETS[md];
/** Gespielte Spieltage der laufenden Saison. */
export const played = (liga) => liga.divs[liga.mine].res.length;

/** Dein Spiel an einem Spieltag: { md, week, home, oppId, res: [meine, gegner] | null }. */
export function fixture(liga, md) {
  const d = liga.divs[liga.mine];
  const i = pairings(md).findIndex((p) => p.some((x) => d.ids[x] === HUMAN_ID));
  const [a, b] = pairings(md)[i];
  const home = d.ids[a] === HUMAN_ID;
  const r = d.res[md]?.[i];
  return { md, week: weekOf(liga, md), home, oppId: d.ids[home ? b : a], res: r ? (home ? [r[0], r[1]] : [r[1], r[0]]) : null };
}
export const fixtures = (liga) => OFFSETS.map((_, md) => fixture(liga, md));
/** Nächstes ungespieltes Spiel oder null. */
export const nextFixture = (liga) => (active(liga) && played(liga) < OFFSETS.length ? fixture(liga, played(liga)) : null);
/** Spiel, das in dieser Woche ansteht (oder überfällig ist), sonst null. */
export function dueFixture(liga, week) {
  const f = nextFixture(liga);
  return f && f.week <= week ? f : null;
}

/** Tabelle einer Klasse: Siegpunkte (2 je Sieg), dann Legdifferenz, gewonnene Legs. */
export function tableOf(liga, div = liga.mine) {
  const d = liga.divs[div];
  const rows = d.ids.map((id) => ({ id, p: 0, w: 0, l: 0, lf: 0, la: 0, pts: 0 }));
  d.res.forEach((games, md) => games.forEach(([x, y], i) => {
    const [a, b] = pairings(md)[i];
    for (const [r, f, g] of [[rows[a], x, y], [rows[b], y, x]]) { r.p++; r.lf += f; r.la += g; if (f > g) { r.w++; r.pts += 2; } else r.l++; }
  }));
  rows.sort((a, b) => b.pts - a.pts || (b.lf - b.la) - (a.lf - a.la) || b.lf - a.lf || (a.id < b.id ? -1 : 1));
  return rows.map((r, i) => ({ ...r, rank: i + 1, zone: i < UP && div < DIVISIONS.length - 1 ? 'up' : i >= TEAMS - DOWN && div > 0 ? 'down' : '' }));
}

export const formatOf = (div) => ({ setsToWin: 1, legsToWinSet: DIVISIONS[div].legs });
export const nameOf = (liga, id, me = 'Du') => (id === HUMAN_ID ? me : liga.players[id]?.name ?? '?');

/**
 * Trägt dein Ergebnis des nächsten Spieltags ein (legs: [meine, gegner]) und rechnet alle übrigen Spiele des Spieltags.
 * Nach dem letzten Spieltag folgt der Saisonabschluss. Rückgabe: { career, end } (end = Abschluss oder null).
 */
export function reportLiga(career, legs) {
  const liga = structuredClone(career.liga);
  const md = played(liga);
  const need = DIVISIONS[liga.mine].legs;
  const won = legs[0] > legs[1];
  // Kurzformat: in der Tabelle zählt das volle Maß für den Sieger, der Verlierer behält seine Legs (höchstens Maß − 1)
  const mine = won ? [need, Math.min(legs[1], need - 1)] : [Math.min(legs[0], need - 1), need];
  const get = (id) => ligaPlayer(liga.players[id], career);
  liga.divs.forEach((d, k) => {
    const rng = seasonRng(liga, 100 + md * 8 + k);
    d.res.push(pairings(md).map(([a, b]) => {
      const [x, y] = [d.ids[a], d.ids[b]];
      if (x === HUMAN_ID) return mine;
      if (y === HUMAN_ID) return [mine[1], mine[0]];
      return quickMatch([get(x), get(y)], formatOf(k), rng, { firstThrower: 0 }).legsTotal;
    }));
  });
  if (md + 1 < OFFSETS.length) return { career: { ...career, liga }, end: null };
  return endSeason({ ...career, liga });
}
/** Nicht angetreten: zählt als 0:n. */
export const forfeitLiga = (career) => reportLiga(career, [0, DIVISIONS[career.liga.mine].legs]);

/** Saisonabschluss: Preisgeld und Ruf, Auf- und Abstieg in allen Klassen, leichte Veränderung der Gegner, neue Saison. */
function endSeason(career) {
  const liga = career.liga;
  const rng = seasonRng(liga, 7);
  const tables = liga.divs.map((_, k) => tableOf(liga, k));
  const div = liga.mine;
  const { rank } = tables[div].find((r) => r.id === HUMAN_ID);
  const top = DIVISIONS.length - 1;
  const move = rank <= UP && div < top ? 1 : rank > TEAMS - DOWN && div > 0 ? -1 : 0;
  const prize = DIVISIONS[div].prizes[rank - 1] ?? 0;
  const end = { season: liga.season, div, rank, move, prize, table: tables[div].map((r) => ({ ...r, name: nameOf(liga, r.id, career.player.name) })) };

  const next = tables.map((t, k) => t.filter((r) => r.zone === '').map((r) => r.id)
    .concat(k > 0 ? tables[k - 1].filter((r) => r.zone === 'up').map((r) => r.id) : [], k < top ? tables[k + 1].filter((r) => r.zone === 'down').map((r) => r.id) : []));
  for (const p of Object.values(liga.players)) for (const a of ATTRS) p.ratings[a] = Math.round(clamp(p.ratings[a] + rng.gauss() * 1.5, 8, 92) * 10) / 10;
  // Der Letzte der untersten Klasse hört auf, ein Neuer kommt dazu
  const out = tables[0].at(-1).id;
  if (out !== HUMAN_ID) {
    const p = makePlayer(liga, rng, DIVISIONS[0].mean);
    delete liga.players[out];
    liga.players[p.id] = p;
    next[0][next[0].indexOf(out)] = p.id;
  }
  const lastWeek = weekOf(liga, OFFSETS.length - 1);
  const fin = finOf(career);
  return {
    career: {
      ...career,
      liga: { ...liga, mine: div + move, season: liga.season + 1, start: Math.max(liga.start + SPAN, lastWeek + 2), divs: next.map((ids) => ({ ids: shuffle(ids, rng), res: [] })), last: end, history: [...liga.history, { season: end.season, div, rank, move, prize }].slice(-60) },
      fin: { ...fin, cash: fin.cash + prize, repBoost: fin.repBoost + (rank === 1 ? DIVISIONS[div].rep : 0), totals: { ...fin.totals, liga: (fin.totals.liga ?? 0) + prize } },
    },
    end,
  };
}
