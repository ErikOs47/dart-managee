// Dynamische Welt (Phase 3): Spielerpool, wöchentliche Turniere, Rangliste, Jahreswechsel
// mit Karriereenden und Nachwuchs. Reine Logik, deterministisch aus Seed + Woche, Zustand = JSON.
//
// Phase 4: Jede Woche laufen mehrere Turniere nach Kalender (calendar.js: Amateur Open bis Weltmeisterschaft,
// Formate in tournament.js). Das Preisgeld aller Turniere speist die 24-Monats-Rangliste, die Tourkarte
// (Top 112 + Q-School-Karten) entscheidet über die Teilnahme. Der Mensch ist ein Weltspieler (`human: true`,
// ID 'me'), wird aber nicht von der Welt entwickelt (das macht die Karriere) und startet nur, wo er sich anmeldet.
// Hat der Mensch ein Spiel, hält `stepWorld` an: `world.session` speichert das laufende Turnier,
// `resolveHumanMatch` setzt mit seinem Ergebnis fort. Die Woche läuft erst danach weiter.
import { createRng } from './rng.js';
import { ATTRS, createPlayer, learningAge, advanceWeek, adaptivePlan, overall, weekRng, makeAging, makeTraits, capOf, cumulativeDecay } from './player.js';
import { createTournament, runTournament, reportMatch, pendingMatch, seedOrder } from './tournament.js';
import { weekEvents, eventInfo, entryList, slotOf, assignFields, eligibility, EVENTS, CARD_WEEKS, yearWeek, YEAR } from './calendar.js';
import { countryName, makeName, pickCountry } from './names.js';
import { proList, proValues, realLedger, FILL_MAX } from './realworld.js';
import { rankTable, RANKING_WEEKS } from './ranking.js';

export const WORLD_VERSION = 2;
export const HUMAN_ID = 'me';
export { seedOrder };
export const WORLD_PRODIGY_CHANCE = 0.004; // pro Nachwuchsspieler (Wunderkinder sind echte Ausnahmen)
export const MAX_AGE = 70; // harte Obergrenze; reale Spieler hören meist früher auf, wenn sie nicht mehr mithalten
export const RETIRE = { scale: 2 }; // Stellschraube: Karriereende-Neigung insgesamt
const NEWS_KEEP = 80;
export const REAL_YOUTH = { mean: 62, lift: 8 };
const FILL_MEAN = 45; // mittleres Talent der Auffüller in der Welt mit echten Profis
const RESULTS_KEEP = 60;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerpTable = (x, t) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const [x0, y0] = t[i - 1]; const [x1, y1] = t[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return t.at(-1)[1];
};

/** Anteil des Potenzials, den ein Spieler dieses Alters im Aufbau erreicht hat; der Abbau kommt aus dem Alterungsprofil. */
export const careerProgress = (age) => lerpTable(age, [[16, 0.5], [17, 0.58], [18, 0.65], [20, 0.75], [22, 0.84], [26, 0.94], [30, 0.99], [34, 1], [90, 1]]);

const AGE_BANDS = [[16, 19, 18], [20, 25, 27], [26, 31, 28], [32, 37, 16], [38, 44, 10], [45, 54, 7], [55, 66, 1.5]]; // [von, bis, Gewicht]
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
function makeWorldPlayer(world, rng, names, { age, kind = 'normal', mean = 55, lift = 0, survivor = false }) {
  const country = pickCountry(rng);
  const name = makeName(country, rng, names);
  let talent;
  let potential;
  if (kind === 'prodigy') { talent = Math.round(95 + rng.next() * 5); potential = Math.round(97 + rng.next() * 2); }
  else {
    talent = Math.round(clamp(mean + rng.gauss() * 18, 10, 90));
    // Wer mit 45+ noch mithält, war meist auch ein überdurchschnittliches Talent (zweite Ziehung, die bessere zählt)
    if (survivor && age >= 45) talent = Math.max(talent, Math.round(clamp(mean + rng.gauss() * 18, 10, 90)));
    potential = Math.round(clamp(45 + lift + talent * 0.5 + rng.gauss() * 4, 40, 98)); }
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


const hashSeed = (seed, week, k) => (seed ^ Math.imul(week + 4096, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b)) >>> 0;

/**
 * Neue Welt mit `size` KI-Spielern; 104 Wochen Vorgeschichte (Kalender ohne Entwicklung) füllen die Rangliste.
 * real: echte Profis besetzen die Spitze (realworld.js), erfundene Spieler füllen auf; false = nur erfundene Spieler.
 * week: Startwoche; > 0, wenn eine laufende Karriere eine neue Welt braucht (z. B. Import aus einer alten Version).
 */
export function createWorld({ seed = 1, size = 480, week = 0, real = true, firstId = 1 } = {}) {
  const rng = createRng(seed);
  let world = { v: WORLD_VERSION, seed, size, week, nextId: firstId, players: [], retired: [], ledger: [], news: [], history: [], results: [], cards: {}, qualified: [], entries: {}, session: null };
  const names = new Set();
  if (real) for (const pro of proList().slice(0, size)) { names.add(pro.name); world.players.push(makePro(pro, rng)); }
  while (world.players.length < size) {
    const p = makeWorldPlayer(world, rng, names, { age: sampleAge(rng), survivor: true, mean: real ? FILL_MEAN : 55 });
    world.players.push(real ? { ...p, ratings: Object.fromEntries(ATTRS.map((a) => [a, Math.min(p.ratings[a], FILL_MAX)])) } : p);
  }
  for (let w = week - RANKING_WEEKS; w < week; w++) {
    const run = runEvents(world, w, world.players);
    world = settle(world, w, world.players, run.done, { quiet: true }).world;
  }
  if (real) {
    world.real = true;
    world.ledger = realLedger(world.ledger, world.players, week);
    world.cards = Object.fromEntries(world.players.filter((p) => p.pro?.card).map((p) => [p.id, week + YEAR])); // echte Karten der Saison 2026, gültig bis Ende 2027
  }
  return world;
}

/** Profi aus den echten Daten (realworld.js). */
function makePro(pro, rng) {
  const v = proValues(pro, rng, makeTraits(rng));
  const aging = makeAging(rng, v.talent);
  // Das gemessene Niveau ist das heutige: wer es mit über 40 noch hält, baut später und langsamer ab
  if (v.age > 38) { aging.onset = Math.max(aging.onset, Math.round(Math.min(v.age - 1, 52))); aging.rate = Math.min(aging.rate, 1); }
  const p = createPlayer({ aging, traits: v.traits, id: `r${pro.rank}`, name: pro.name, age: v.age, talent: v.talent, potential: v.potential, ratings: v.ratings, style: randomStyle(rng), seed: rng.int(2 ** 30), experience: clamp((v.age - 16) * 4, 0, 100) });
  return { ...p, country: pro.country, pro: { rank: pro.rank, money: pro.money, avg: pro.avg, n: pro.n, born: pro.born, card: pro.card } };
}

/**
 * Tauscht in einer laufenden Welt alle erfundenen Spieler gegen die echten Profis (plus neue Auffüller). Woche, eigener Spieler,
 * eigenes Preisgeld, eigene Tourkarte, Anmeldungen und eigene Siege bleiben; Siege und Jahreswertungen der alten Spieler entfallen.
 */
export function withRealPros(world) {
  if (world.session) throw new Error('Erst das laufende Turnier zu Ende spielen');
  const me = humanOf(world);
  const mine = (o) => (o?.[HUMAN_ID] !== undefined ? { [HUMAN_ID]: o[HUMAN_ID] } : {});
  const next = createWorld({ seed: world.seed, size: world.size, week: world.week, firstId: world.nextId });
  const own = new Map(world.ledger.map((e) => [e.week, e.prizes[HUMAN_ID]]));
  return {
    ...next,
    players: me ? [...next.players, me] : next.players,
    ledger: next.ledger.map((e) => (own.get(e.week) ? { ...e, prizes: { ...e.prizes, [HUMAN_ID]: own.get(e.week) } } : e)),
    cards: { ...next.cards, ...mine(world.cards) },
    qualified: [...next.qualified, ...world.qualified.filter((id) => id === HUMAN_ID)],
    entries: world.entries,
    winners: (world.winners ?? []).filter((x) => x.id === HUMAN_ID),
    earn: mine(world.earn),
    results: world.results.filter((r) => r.human),
    history: world.history.filter((h) => h.number1.id === HUMAN_ID),
    news: [{ week: world.week, text: 'Die echten Profis sind auf der Tour.' }],
  };
}

/** Fügt den Menschen als Weltspieler hinzu (ohne Preisgeld, ohne Tourkarte). country: Ländercode. */
export function addHuman(world, player, country = 'DE') {
  const me = { ...player, id: HUMAN_ID, human: true, country };
  return { ...world, players: [...world.players.filter((p) => !p.human), me] };
}

/** Übernimmt Werte des Karrierespielers (Fähigkeiten, Form, Verletzung …) in den Weltspieler. */
export function syncHuman(world, player) {
  const old = world.players.find((p) => p.human);
  if (!old) return addHuman(world, player);
  return { ...world, players: world.players.map((p) => (p.human ? { ...player, id: HUMAN_ID, human: true, country: old.country } : p)) };
}

export const humanOf = (world) => world.players.find((p) => p.human) ?? null;

/** Spielt die Turniere des Menschen der Reihe nach; hält beim ersten offenen Spiel an: { current, next } oder null. */
function playHuman(queue, done, get) {
  for (let i = 0; i < queue.length; i++) {
    if (runTournament(queue[i], get, HUMAN_ID)) return { current: queue[i], next: queue.slice(i + 1) };
    done.push(queue[i]);
  }
  return null;
}

/** Besetzt und spielt die Turniere der Woche; hält beim ersten offenen Spiel des Menschen an. */
function runEvents(world, week, players) {
  const table = rankTable(players, world.ledger, week, world.cards);
  const fields = assignFields({ week, seed: world.seed, table, players, humanEntry: world.entries?.[week] ?? null, qualified: new Set(world.qualified) });
  const byId = new Map(players.map((p) => [p.id, p]));
  const get = (id) => byId.get(id);
  const done = [];
  const mine = [];
  fields.forEach(({ ev, entrants }, k) => {
    const t = createTournament({ id: `${week}:${ev.id}`, name: eventInfo(week, ev.id).title, tier: ev.tier, kind: ev.kind, entrants, seed: hashSeed(world.seed, week, k), legs: ev.legs, sets: ev.sets, groupLegs: ev.groupLegs, leagueLegs: ev.leagueLegs, twoClear: ev.twoClear, prizes: ev.prizes, stopAfter: ev.stopAfter ?? null, week });
    t.evId = ev.id;
    if (entrants.includes(HUMAN_ID)) mine.push(t); // höchstens zwei: eines unter der Woche, eines am Wochenende
    else { runTournament(t, get); done.push(t); }
  });
  mine.sort((a, b) => (slotOf(a.evId) === 'mid' ? 0 : 1) - (slotOf(b.evId) === 'mid' ? 0 : 1));
  return { done, open: playHuman(mine, done, get) };
}

/** Wochenabschluss: Preisgeld, Karten, WM-Plätze, Ergebnisse, Nachrichten. */
function settle(world, week, players, done, { quiet = false } = {}) {
  const prizes = {};
  const results = [];
  const news = [];
  const cards = { ...world.cards };
  let qualified = world.qualified;
  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const winners = [];
  const earn = { ...(world.earn ?? {}) };
  for (const t of done) {
    if (EVENTS[t.evId]?.ranking !== false) for (const [id, amount] of Object.entries(t.result.prizes)) prizes[id] = (prizes[id] ?? 0) + amount; // Premier League zählt nicht für die Order of Merit
    if (t.evId === 'quali') qualified = t.result.survivors;
    if (t.evId === 'worlds') qualified = [];
    if (t.evId === 'qschool') for (const id of t.result.survivors) cards[id] = week + CARD_WEEKS;
    if (quiet) continue;
    for (const [id, amount] of Object.entries(t.result.prizes)) earn[id] = (earn[id] ?? 0) + amount; // Karrieregewinn inkl. Premier League
    const winner = t.result.winner;
    if (winner && t.tier >= 2) winners.push({ w: week, e: t.evId, id: winner, n: nameOf.get(winner) });
    const row = { week, id: t.evId, name: t.name, tier: t.tier, winnerId: winner, winner: winner ? nameOf.get(winner) : null, finalist: t.result.finalist ? nameOf.get(t.result.finalist) : null, count: t.entrants.length };
    if (t.entrants.includes(HUMAN_ID)) row.human = { text: t.exits[HUMAN_ID]?.text ?? 'dabei', prize: t.result.prizes[HUMAN_ID] ?? 0 };
    if (t.result.survivors) row.survivors = t.result.survivors.length;
    results.push(row);
    if (winner && (t.tier >= 3 || winner === HUMAN_ID)) news.push({ week: week + 1, text: winner === HUMAN_ID ? `Du gewinnst ${t.name}!` : `${nameOf.get(winner)} gewinnt ${t.name}.` });
  }
  for (const [id, until] of Object.entries(cards)) if (until <= week) delete cards[id];
  const entries = Object.fromEntries(Object.entries(world.entries ?? {}).filter(([w]) => Number(w) > week));
  const ledger = [...world.ledger, { week, prizes }].filter((e) => e.week > week - RANKING_WEEKS);
  return { world: { ...world, players, ledger, cards, qualified, entries, session: null, week: week + 1, results: quiet ? world.results : [...world.results, ...results].slice(-RESULTS_KEEP), winners: [...(world.winners ?? []), ...winners], earn: quiet ? world.earn : earn }, results, news };
}

/** Wahrscheinlichkeit, dass ein Spieler zum Jahreswechsel aufhört. Entscheidend ist, ob er noch mithält
 * (Rang), nicht allein das Alter: wer oben bleibt, spielt weiter (auch jenseits der 50); wer abgehängt ist
 * und älter wird, hört bald auf. Das Alter verschärft jeweils (×0,3 mit 33 → ×1,7 mit 45 → ×2,9 mit 55). */
export function retireChance(age, rank) {
  if (age >= MAX_AGE) return 1;
  if (age < 33) return 0;
  const level = rank <= 16 ? 0.004 : rank <= 64 ? 0.01 : rank <= 128 ? 0.02 : rank <= 256 ? 0.08 : 0.12;
  return clamp(level * RETIRE.scale * (0.3 + 0.12 * (age - 33)), 0, 0.6);
}

/** Jahreswechsel: Karriereenden und Nachwuchs (der Mensch bleibt). Gibt { world, retired, news } zurück. */
function rollOver(world, week, rng) {
  const table = rankTable(world.players, world.ledger, week, world.cards);
  const rankOf = new Map(table.map((r) => [r.id, r.rank]));
  const news = [];
  const stay = [];
  const retired = [];
  for (const p of world.players) {
    if (p.human) { stay.push(p); continue; }
    const age = Math.floor(p.age);
    const rank = rankOf.get(p.id);
    if (rng.next() < retireChance(age, rank)) {
      retired.push({ id: p.id, name: p.name, country: p.country, age, bestRank: rank });
      if (rank <= 50) news.push({ week, text: `${p.name} (${age}, ${countryName(p.country)}) beendet die Karriere, Weltranglistenplatz ${rank}.` });
    } else stay.push(p);
  }
  const next = { ...world, players: stay };
  const names = new Set([...stay.map((p) => p.name), ...world.retired.map((r) => r.name)]);
  // Neben echten Profis muss der Nachwuchs stärker sein, sonst verflacht die Spitze mit den Karriereenden
  const { mean, lift } = world.real ? REAL_YOUTH : { mean: 52, lift: 0 };
  while (next.players.filter((p) => !p.human).length < world.size) {
    const kind = rng.next() < WORLD_PRODIGY_CHANCE ? 'prodigy' : 'normal';
    const age = kind === 'prodigy' ? 16 + rng.int(2) : 16 + rng.int(3);
    const p = makeWorldPlayer(next, rng, names, { age, kind, mean, lift });
    next.players.push(p);
    if (kind === 'prodigy') news.push({ week, text: `Wunderkind ${p.name} (${age}) betritt die Tour: ein Jahrhundertalent.` });
  }
  return { world: next, retired, news };
}

/** Schließt die Woche ab (Rang-1-Wechsel, Jahreswechsel) und liefert das Schrittergebnis. */
function closeWeek(world, week, players, done) {
  const { world: settled, results, news: evNews } = settle(world, week, players, done);
  let next = settled;
  const news = [...evNews];
  const prev = rankTable(world.players, world.ledger, week, world.cards)[0];
  const now = rankTable(players, next.ledger, week + 1, next.cards)[0];
  if (prev.id !== now.id) news.push({ week: week + 1, text: now.id === HUMAN_ID ? 'Du bist die neue Nummer 1 der Weltrangliste!' : `${players.find((p) => p.id === now.id).name} ist neue Nummer 1 der Weltrangliste.` });
  const history = [...world.history];
  if ((week + 1) % YEAR === 0) {
    const top = rankTable(players, next.ledger, week + 1, next.cards)[0];
    const topP = players.find((p) => p.id === top.id);
    const wm = results.find((r) => r.id === 'worlds');
    history.push({ year: (week + 1) / YEAR, number1: { id: top.id, name: topP.name, money: top.money }, champion: wm?.winner ?? null });
    const ro = rollOver(next, week + 1, weekRng(world.seed + 7, week));
    next = ro.world;
    next.retired = [...world.retired, ...ro.retired].slice(-300);
    news.push(...ro.news);
  }
  next.history = history;
  next.news = [...world.news, ...news].slice(-NEWS_KEEP);
  return { world: next, events: results, news, pending: null };
}

/**
 * Eine Woche weiter: KI-Entwicklung (Standardplan), alle Turniere des Kalenders, bei Jahreswechsel Karriereenden/Nachwuchs.
 * Pure Funktion: gibt { world, events, news, pending } zurück. Ist `pending` gesetzt, wartet ein Spiel des Menschen
 * (Woche noch nicht beendet): `resolveHumanMatch` fortsetzen. Der Eingabezustand bleibt unverändert.
 */
export function stepWorld(world) {
  if (world.session) return { world, events: [], news: [], pending: pendingOf(world) };
  const week = world.week;
  const devRng = weekRng(world.seed, week);
  const players = world.players.map((p) => (p.human ? p : advanceWeek(p, adaptivePlan(p), devRng).player));
  const run = runEvents(world, week, players);
  if (run.open) return { world: { ...world, players, session: { week, done: run.done, ...run.open } }, events: [], news: [], pending: pendingOf({ players, session: run.open }) };
  return closeWeek(world, week, players, run.done);
}

/** Das offene Spiel des Menschen: { a, b, opponent: Spieler, fmt: { setsToWin, legsToWinSet }, round, tournament, event } oder null. */
export function pendingOf(world) {
  const cur = world.session?.current;
  if (!cur) return null;
  const pm = pendingMatch(cur, HUMAN_ID);
  if (!pm) return null;
  const oppId = pm.a === HUMAN_ID ? pm.b : pm.a;
  return { ...pm, opponent: world.players.find((p) => p.id === oppId), humanFirst: pm.a === HUMAN_ID, event: cur.evId };
}

/**
 * Setzt die wartende Woche mit dem Ergebnis des Menschen fort. result: { winner: 'me' | Gegner-ID, legs: [meine, gegner], sets?: [meine, gegner] }
 * (das Match hat der Mensch am Board gespielt). Rückgabe wie stepWorld (pending, wenn in derselben Woche noch ein Spiel ansteht).
 */
export function resolveHumanMatch(world, result) {
  if (!world.session?.current) throw new Error('Kein offenes Spiel');
  const { week, done } = world.session;
  const cur = structuredClone(world.session.current);
  const byId = new Map(world.players.map((p) => [p.id, p]));
  const get = (id) => byId.get(id);
  const pm = pendingMatch(cur, HUMAN_ID);
  // Ergebnisse sind aus Sicht des Menschen; im Turnier stehen sie in der Reihenfolge a, b
  const flip = pm.a !== HUMAN_ID;
  const arr = (v) => (v && flip ? [v[1], v[0]] : v);
  reportMatch(cur, pm.index, { winner: result.winner, legs: arr(result.legs), sets: arr(result.sets) });
  // Ergebnis aus Sicht des Menschen für die Chronik der Karriere
  const m = cur.rounds.at(-1).matches[pm.index];
  const mine = pm.a === HUMAN_ID ? m.legs : [m.legs[1], m.legs[0]];
  const oppId = pm.a === HUMAN_ID ? pm.b : pm.a;
  const last = { won: m.winner === HUMAN_ID, legsMe: mine[0], legsOpp: mine[1], legsPlayed: mine[0] + mine[1], opponent: get(oppId), round: pm.round, tournament: pm.tournament };
  const all = structuredClone(done);
  const open = playHuman([cur, ...structuredClone(world.session.next ?? [])], all, get);
  if (open) return { world: { ...world, session: { week, done: all, ...open } }, events: [], news: [], pending: pendingOf({ players: world.players, session: open }), last };
  return { ...closeWeek(world, week, world.players, all), last };
}

/** Ist der Mensch in dieser Woche für das Turnier angemeldet? */
export const isEntered = (world, week, evId) => entryList(world.entries?.[week]).includes(evId);

/** Meldet den Menschen von einem Turnier ab. */
export function leaveEvent(world, week, evId) {
  const rest = entryList(world.entries?.[week]).filter((id) => id !== evId);
  const entries = { ...world.entries };
  if (rest.length) entries[week] = rest; else delete entries[week];
  return { ...world, entries };
}

/** Anmeldung des Menschen für ein Turnier einer (künftigen) Woche; null meldet alles ab. Je Platz der Woche (calendar.js) eine Anmeldung. */
export function enterEvent(world, week, evId) {
  const entries = { ...world.entries };
  if (evId === null) delete entries[week];
  else entries[week] = [...entryList(entries[week]).filter((id) => slotOf(id) !== slotOf(evId)), evId];
  return { ...world, entries };
}

/** Kalender der nächsten Wochen aus Sicht des Menschen: [{ week, events: [{ id, ev, ok, reason, entered }] }]. */
export function humanCalendar(world, weeks = 10) {
  const me = humanOf(world);
  const table = rankTable(world.players, world.ledger, world.week, world.cards);
  const row = me ? table.find((r) => r.id === me.id) : null;
  const q = new Set(world.qualified);
  const out = [];
  for (let k = 0; k < weeks; k++) {
    const week = world.week + k;
    const events = weekEvents(week).map((id) => {
      const ev = EVENTS[id];
      const e = row ? eligibility(ev, { rank: row.rank, card: row.tourCard, qualified: q.has(me.id) }) : { ok: false, reason: '' };
      return { id, ev, at: eventInfo(week, id), ok: e.ok, reason: e.reason, entered: isEntered(world, week, id) };
    });
    out.push({ week, yearWeek: yearWeek(week), events });
  }
  return out;
}
