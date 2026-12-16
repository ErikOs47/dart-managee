// Dynamische Welt (Phase 3): Spielerpool, wöchentliche Turniere, Rangliste, Jahreswechsel
// mit Karriereenden und Nachwuchs. Reine Logik, deterministisch aus Seed + Woche, Zustand = JSON.
//
// Jede Woche läuft ein „Pro Open“ (128 Spieler, K.-o.): die 64 Bestplatzierten sind gesetzt/qualifiziert,
// 64 weitere Plätze werden unter allen übrigen gesund gemeldeten Spielern ausgelost. Die Spiele laufen
// über das schnelle Modell (quicksim.js). Das Preisgeld speist die 24-Monats-Rangliste. Phase 4 ersetzt
// diese Wochenturniere durch Kalender, Formate und Qualifikation.
import { createRng } from './rng.js';
import { ATTRS, createPlayer, learningAge, advanceWeek, adaptivePlan, overall, weekRng, makeAging, makeTraits, capOf, cumulativeDecay } from './player.js';
import { quickMatch } from './quicksim.js';
import { COUNTRIES, makeName, pickCountry } from './names.js';
import { rankTable, RANKING_WEEKS } from './ranking.js';

export const WORLD_VERSION = 1;
export const FIELD = 128;
export const SEEDED = 16;
export const PRIZES = [500, 1000, 2000, 3500, 6000, 10000, 16000, 30000]; // Ausscheiden in Runde 1–7, Sieger
export const ROUND_LEGS = [5, 5, 6, 6, 7, 8, 9];                       // Legs zum Sieg je Runde
export const ROUND_NAMES = ['Letzte 128', 'Letzte 64', 'Letzte 32', 'Letzte 16', 'Viertelfinale', 'Halbfinale', 'Finale'];
export const PRIZE_TOTAL = 64 * 500 + 32 * 1000 + 16 * 2000 + 8 * 3500 + 4 * 6000 + 2 * 10000 + 16000 + 30000;
export const WORLD_PRODIGY_CHANCE = 0.004; // pro Nachwuchsspieler (Wunderkinder sind echte Ausnahmen)
export const MAX_AGE = 70; // harte Obergrenze; reale Spieler hören meist früher auf, wenn sie nicht mehr mithalten
const NEWS_KEEP = 80;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerpTable = (x, t) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const [x0, y0] = t[i - 1]; const [x1, y1] = t[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return t.at(-1)[1];
};

/** Anteil des Potenzials, den ein Spieler dieses Alters im Aufbau erreicht hat; der Abbau kommt aus dem Alterungsprofil. */
export const careerProgress = (age) => lerpTable(age, [[16, 0.5], [17, 0.58], [18, 0.65], [20, 0.75], [22, 0.84], [26, 0.94], [30, 0.99], [34, 1], [90, 1]]);

const AGE_BANDS = [[16, 19, 18], [20, 25, 27], [26, 31, 28], [32, 37, 16], [38, 44, 8], [45, 54, 4], [55, 66, 0.6]]; // [von, bis, Gewicht]
function sampleAge(rng) {
  const total = AGE_BANDS.reduce((t, b) => t + b[2], 0);
  let x = rng.next() * total;
  for (const [lo, hi, w] of AGE_BANDS) { x -= w; if (x < 0) return lo + rng.int(hi - lo + 1); }
  return 25;
}

const FAV_DOUBLES = [16, 16, 20, 20, 8, 10, 18, 12];
function randomStyle(rng) {
  return { scoringTarget: rng.next() < 0.8 ? 20 : 19, favDouble: FAV_DOUBLES[rng.int(FAV_DOUBLES.length)], aggression: Math.round((0.3 + rng.next() * 0.7) * 100) / 100 };
}

/** Ein Weltspieler. `kind`: 'normal' | 'prodigy'. Werte folgen Alter und Potenzial (careerProgress). */
function makeWorldPlayer(world, rng, names, { age, kind = 'normal', mean = 55, survivor = false }) {
  const country = pickCountry(rng);
  const name = makeName(country, rng, names);
  let talent;
  let potential;
  if (kind === 'prodigy') { talent = Math.round(95 + rng.next() * 5); potential = Math.round(97 + rng.next() * 2); }
  else {
    talent = Math.round(clamp(mean + rng.gauss() * 18, 10, 90));
    // Wer mit 45+ noch mithält, war meist auch ein überdurchschnittliches Talent (zweite Ziehung, die bessere zählt)
    if (survivor && age >= 45) talent = Math.max(talent, Math.round(clamp(mean + rng.gauss() * 18, 10, 90)));
    potential = Math.round(clamp(45 + talent * 0.5 + rng.gauss() * 4, 40, 98)); }
  const traits = makeTraits(rng);
  // Frühentwickler sind in jungen Jahren weiter, Spätzünder weiter hinten (Zeitstauchung der Lernkurve)
  const progress = kind === 'prodigy' ? clamp(0.82 + rng.next() * 0.1, 0, 1) : clamp(careerProgress(learningAge(age, traits.maturity).eff) + rng.gauss() * 0.03, 0.3, 1);
  const base = potential * progress;
  let aging = makeAging(rng, talent);
  // Auswahleffekt der Startwelt: wer mit 40+ noch spielt, hat meist ein günstiges Profil (spät, langsam).
  // Je älter, desto mehr Ziehungen; behalten wird das Profil mit dem geringsten bisherigen Abbau.
  if (survivor && age >= 40) {
    for (let t = Math.floor((age - 38) / 4); t > 0; t--) {
      const cand = makeAging(rng, talent);
      if (cumulativeDecay('scoring', age, cand) < cumulativeDecay('scoring', age, aging)) aging = cand;
    }
  }
  // Wer schon über seinem Abbaubeginn liegt, hat bereits verloren (je Attribut, nach eigenem Profil)
  const ratings = Object.fromEntries(ATTRS.map((a) => [a, clamp(base + rng.gauss() * 3 - cumulativeDecay(a, age, aging), 5, capOf({ potential, traits }, a))]));
  const p = createPlayer({ aging, traits, id: `p${world.nextId++}`, name, age, talent, potential, ratings, style: randomStyle(rng), seed: rng.int(2 ** 30), experience: clamp((age - 16) * 3, 0, 100) });
  return { ...p, country: country.code };
}


/** Neue Welt mit `size` Spielern; 104 Wochen Vorgeschichte füllen die Rangliste. */
export function createWorld({ seed = 1, size = 480 } = {}) {
  const rng = createRng(seed);
  const world = { v: WORLD_VERSION, seed, size, week: 0, nextId: 1, players: [], retired: [], ledger: [], news: [], history: [] };
  const names = new Set();
  for (let i = 0; i < size; i++) world.players.push(makeWorldPlayer(world, rng, names, { age: sampleAge(rng), survivor: true }));
  // Vorgeschichte: Turniere ohne Entwicklung, Wochen −104 … −1
  for (let w = -RANKING_WEEKS; w < 0; w++) {
    const { entry } = playEvent(world.players, world.ledger, w, weekRng(seed ^ 0x9e3779b9, w));
    world.ledger.push(entry);
  }
  return world;
}

/** Standardplätze einer Turnierrunde-Auslosung: Reihenfolge der Setzplätze im Baum (1 gegen n usw.). */
export function seedOrder(n) {
  let order = [1];
  while (order.length < n) { const size = order.length * 2; order = order.flatMap((s) => [s, size + 1 - s]); }
  return order;
}

/**
 * Ein Pro Open. Rückgabe: { entry: { week, prizes }, result: { winner, finalist, rounds, field } }.
 * `week` bestimmt die Rangliste (Fenster), `players` darf verletzte Spieler enthalten (sie starten nicht).
 */
export function playEvent(players, ledger, week, rng) {
  const ranked = rankTable(players, ledger, week);
  const byId = new Map(players.map((p) => [p.id, p]));
  const healthy = ranked.filter((r) => byId.get(r.id).injuredWeeks === 0);
  const sureStarters = healthy.slice(0, FIELD / 2);
  const pool = healthy.slice(FIELD / 2);
  // Auslosung der übrigen Plätze (Fisher-Yates, deterministisch)
  for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const field = [...sureStarters, ...pool.slice(0, FIELD - sureStarters.length)].map((r) => r.id);
  // Setzung: die ersten SEEDED nach Rangliste, der Rest wird gelost
  const rest = field.slice(SEEDED);
  for (let i = rest.length - 1; i > 0; i--) { const j = rng.int(i + 1); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  const bySeed = [...field.slice(0, SEEDED), ...rest];
  let alive = seedOrder(bySeed.length).map((s) => bySeed[s - 1]);
  const prizes = {};
  const rounds = [];
  for (let r = 0; alive.length > 1; r++) {
    const next = [];
    const matches = [];
    for (let i = 0; i < alive.length; i += 2) {
      const a = byId.get(alive[i]);
      const b = byId.get(alive[i + 1]);
      const m = quickMatch([a, b], { setsToWin: 1, legsToWinSet: ROUND_LEGS[r] }, rng, { firstThrower: rng.int(2) });
      const [win, lose] = m.winner === 0 ? [a, b] : [b, a];
      prizes[lose.id] = PRIZES[r];
      next.push(win.id);
      matches.push({ a: a.id, b: b.id, winner: win.id, legs: m.legsTotal });
    }
    rounds.push({ name: ROUND_NAMES[r], matches });
    alive = next;
  }
  prizes[alive[0]] = PRIZES.at(-1);
  const final = rounds.at(-1).matches[0];
  const finalist = final.a === alive[0] ? final.b : final.a;
  return { entry: { week, prizes }, result: { winner: alive[0], finalist, rounds, field } };
}

/**
 * Wahrscheinlichkeit, dass ein Spieler zum Jahreswechsel aufhört. Entscheidend ist, ob er noch mithält
 * (Rang), nicht allein das Alter: wer oben bleibt, spielt weiter (auch jenseits der 50); wer abgehängt ist
 * und älter wird, hört bald auf. Das Alter verschärft jeweils (×0,3 mit 33 → ×1,7 mit 45 → ×2,9 mit 55).
 */
export function retireChance(age, rank) {
  if (age >= MAX_AGE) return 1;
  if (age < 33) return 0;
  const level = rank <= 16 ? 0.01 : rank <= 64 ? 0.025 : rank <= 128 ? 0.05 : rank <= 256 ? 0.1 : 0.15;
  return clamp(level * (0.3 + 0.12 * (age - 33)), 0, 0.6);
}

/** Jahreswechsel: Karriereenden und Nachwuchs. Gibt { players, retired, news } zurück. */
function rollOver(world, week, rng) {
  const table = rankTable(world.players, world.ledger, week);
  const rankOf = new Map(table.map((r) => [r.id, r.rank]));
  const news = [];
  const stay = [];
  const retired = [];
  for (const p of world.players) {
    const age = Math.floor(p.age);
    const rank = rankOf.get(p.id);
    if (rng.next() < retireChance(age, rank)) {
      retired.push({ id: p.id, name: p.name, country: p.country, age, bestRank: rank });
      if (rank <= 50) news.push({ week, text: `${p.name} (${age}, ${COUNTRIES.find((c) => c.code === p.country)?.name ?? p.country}) beendet die Karriere, Weltranglistenplatz ${rank}.` });
    } else stay.push(p);
  }
  const next = { ...world, players: stay };
  const names = new Set([...stay.map((p) => p.name), ...world.retired.map((r) => r.name)]);
  const mean = 52;
  while (next.players.length < world.size) {
    const kind = rng.next() < WORLD_PRODIGY_CHANCE ? 'prodigy' : 'normal';
    const age = kind === 'prodigy' ? 16 + rng.int(2) : 16 + rng.int(3);
    const p = makeWorldPlayer(next, rng, names, { age, kind, mean });
    next.players.push(p);
    if (kind === 'prodigy') news.push({ week, text: `Wunderkind ${p.name} (${age}) betritt die Tour: ein Jahrhunderttalent.` });
  }
  return { world: next, retired, news };
}

/**
 * Eine Woche weiter: Entwicklung aller Spieler (Standardplan), ein Pro Open, bei Jahreswechsel Karriereenden/Nachwuchs.
 * Pure Funktion: gibt { world, event, news } zurück, der Eingabezustand bleibt unverändert.
 */
export function stepWorld(world) {
  const week = world.week;
  const devRng = weekRng(world.seed, week);
  const players = world.players.map((p) => advanceWeek(p, adaptivePlan(p), devRng).player);
  const { entry, result } = playEvent(players, world.ledger, week, weekRng(world.seed ^ 0x9e3779b9, week));
  const ledger = [...world.ledger, entry].filter((e) => e.week > week - RANKING_WEEKS);
  let next = { ...world, players, ledger, week: week + 1 };
  const news = [];
  const winner = players.find((p) => p.id === result.winner);
  const prev = rankTable(world.players, world.ledger, week)[0];
  const now = rankTable(players, ledger, week + 1)[0];
  if (prev.id !== now.id) {
    const np = players.find((p) => p.id === now.id);
    news.push({ week: week + 1, text: `${np.name} ist neue Nummer 1 der Weltrangliste.` });
  }
  const history = [...world.history];
  if ((week + 1) % 52 === 0) {
    const top = rankTable(players, ledger, week + 1)[0];
    const topP = players.find((p) => p.id === top.id);
    history.push({ year: (week + 1) / 52, number1: { id: top.id, name: topP.name, money: top.money }, champion: winner.name });
    const ro = rollOver({ ...next, players }, week + 1, weekRng(world.seed + 7, week));
    next = ro.world;
    next.retired = [...world.retired, ...ro.retired].slice(-300);
    news.push(...ro.news);
  }
  next.history = history;
  next.news = [...world.news, ...news].slice(-NEWS_KEEP);
  return { world: next, event: { week: week + 1, winner: winner.name, winnerId: result.winner, finalistId: result.finalist, rounds: result.rounds }, news };
}
