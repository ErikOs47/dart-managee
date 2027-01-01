// Turnier-Zustandsmaschine (Phase 4). Formate: K.-o. (mit Freilosen), Gruppen + K.-o., Liga.
// Der Zustand ist reines JSON. Alle KI-Spiele werden vollständig gespielt (quicksim); ein Spiel des
// Menschen bleibt offen (`pending`), bis sein Ergebnis gemeldet wird (`reportMatch`) oder es simuliert wird.
//
// Setzung: `entrants` ist nach Setzplatz geordnet (Index 0 = Nr. 1). K.-o.: Standardbaum (seedOrder),
// Plätze über der Feldgröße sind Freilose für die Topgesetzten. Gruppen: Setztöpfe, die Köpfe sind die
// besten Gesetzten, der Rest wird je Topf gelost. Preisgeld: K.-o. nach Abstand zum Finale (`fromEnd`),
// bei vorzeitigem Ende (`stopAfter`, z. B. Qualifikation) je Runde (`exit`) plus `survivor`.
import { createRng } from './rng.js';
import { quickMatch } from './quicksim.js';

/** Standardplätze im Turnierbaum: Setzplatz an Position i der ersten Runde (1 gegen n usw.). */
export function seedOrder(n) {
  let order = [1];
  while (order.length < n) { const size = order.length * 2; order = order.flatMap((s) => [s, size + 1 - s]); }
  return order;
}

const nextPow2 = (n) => { let b = 1; while (b < n) b *= 2; return b; };
const log2 = (n) => Math.round(Math.log2(n));
const roundName = (size, field = size) => (size === 2 ? 'Finale' : size === 4 ? 'Halbfinale' : size === 8 ? 'Viertelfinale' : `Letzte ${Math.min(size, field)}`);
const fromEnd = (arr, d, def) => (arr?.length ? arr[Math.min(d, arr.length - 1)] : def);

/** Rundenplan „jeder gegen jeden“ (Kreismethode): Liste von Runden, jede mit Paaren aus Indizes. */
export function roundRobin(n) {
  const m = n % 2 ? n + 1 : n;
  let arr = Array.from({ length: m }, (_, i) => (i < n ? i : null));
  const rounds = [];
  for (let r = 0; r < m - 1; r++) {
    const pairs = [];
    for (let i = 0; i < m / 2; i++) { const a = arr[i]; const b = arr[m - 1 - i]; if (a !== null && b !== null) pairs.push([a, b]); }
    rounds.push(pairs);
    arr = [arr[0], arr[m - 1], ...arr.slice(1, m - 1)];
  }
  return rounds;
}

/**
 * Neues Turnier. kind: 'ko' | 'groups' | 'league'.
 * legs/sets: Legs je Satz bzw. Sätze zum Sieg, indiziert nach Abstand zum Finale (0 = Finale, letzte Zahl gilt für frühere Runden).
 * groupLegs / leagueLegs: Legs zum Sieg in Gruppen- bzw. Ligaspielen.
 */
export function createTournament({ id, name, tier = 1, kind = 'ko', entrants, seed = 1, legs = [5], sets = [1], groupLegs = 4, leagueLegs = 6, playoff = false, twoClear = false, prizes = {}, stopAfter = null, week = 0 }) {
  const n = entrants.length;
  if (n < 2) throw new Error('Turnier braucht mindestens 2 Teilnehmer');
  const t = { id, name, tier, kind, seed, week, entrants: [...entrants], legs, sets, groupLegs, leagueLegs, playoff, twoClear, prizes, stopAfter, rounds: [], alive: [], groups: null, stage: 'ko', koRounds: 0, done: false, result: null, exits: {} };
  if (kind === 'ko') {
    const b = nextPow2(n);
    t.koRounds = log2(b);
    t.alive = seedOrder(b).map((s) => t.entrants[s - 1] ?? null);
    t.stage = 'ko';
    openKo(t);
  } else if (kind === 'groups') {
    if (n % 4 !== 0 || (n / 4 & (n / 4 - 1)) !== 0) throw new Error('Gruppenturnier braucht 4 × 2^k Teilnehmer');
    const g = n / 4;
    const rng = createRng(seed ^ 0x51ed270b);
    const pots = [0, 1, 2, 3].map((k) => t.entrants.slice(k * g, (k + 1) * g));
    for (const pot of pots.slice(1)) for (let i = pot.length - 1; i > 0; i--) { const j = rng.int(i + 1); [pot[i], pot[j]] = [pot[j], pot[i]]; }
    t.groups = Array.from({ length: g }, (_, i) => pots.map((pot) => pot[i]));
    t.koRounds = log2(g * 2);
    t.stage = 'groups';
    openGroupDay(t, 0);
  } else if (kind === 'league') {
    t.stage = 'league';
    openLeagueDay(t, 0);
  } else throw new Error(`Unbekanntes Format: ${kind}`);
  return t;
}

const matchOf = (a, b, extra = {}) => ({ a, b, winner: null, score: null, ...extra });

function koFmt(t, size) {
  const d = log2(size) - 1;
  const setsToWin = fromEnd(t.sets, d, 1);
  return { setsToWin, legsToWinSet: fromEnd(t.legs, d, 5), ...(t.twoClear && setsToWin > 1 ? { twoClear: true } : {}) };
}

function openKo(t) {
  const size = t.alive.length;
  const matches = [];
  for (let i = 0; i < size; i += 2) {
    const a = t.alive[i];
    const b = t.alive[i + 1];
    if (a === null || b === null) matches.push({ a, b, winner: a ?? b, score: null, bye: true });
    else matches.push(matchOf(a, b));
  }
  t.rounds.push({ name: roundName(size, t.entrants.length), stage: 'ko', fmt: koFmt(t, size), matches });
}

function openGroupDay(t, day) {
  const pairs = roundRobin(4)[day];
  const matches = [];
  t.groups.forEach((g, gi) => { for (const [i, j] of pairs) matches.push(matchOf(g[i], g[j], { group: gi })); });
  t.rounds.push({ name: `Gruppenphase, Spieltag ${day + 1}`, stage: 'groups', fmt: { setsToWin: 1, legsToWinSet: t.groupLegs }, matches });
}

function openLeagueDay(t, day) {
  const pairs = roundRobin(t.entrants.length)[day];
  const matches = pairs.map(([i, j]) => matchOf(t.entrants[i], t.entrants[j]));
  t.rounds.push({ name: `Spieltag ${day + 1}`, stage: 'league', fmt: { setsToWin: 1, legsToWinSet: t.leagueLegs }, matches });
}

/** Tabelle: Punkte (Sieg = 2), Legdifferenz, gewonnene Legs, dann Setzplatz. group = Gruppenindex oder null (Liga). */
export function standings(t, group = null) {
  const ids = group === null ? t.entrants : t.groups[group];
  const row = new Map(ids.map((id) => [id, { id, played: 0, wins: 0, points: 0, legsFor: 0, legsAgainst: 0 }]));
  for (const r of t.rounds) {
    if (r.stage === 'ko') continue;
    for (const m of r.matches) {
      if (m.winner === null || (group !== null && m.group !== group)) continue;
      const a = row.get(m.a);
      const b = row.get(m.b);
      if (!a || !b) continue;
      const [la, lb] = m.legs;
      a.played++; b.played++;
      a.legsFor += la; a.legsAgainst += lb; b.legsFor += lb; b.legsAgainst += la;
      const w = m.winner === m.a ? a : b;
      w.wins++; w.points += 2;
    }
  }
  const seedOf = new Map(t.entrants.map((id, i) => [id, i]));
  return [...row.values()].sort((x, y) => y.points - x.points || (y.legsFor - y.legsAgainst) - (x.legsFor - x.legsAgainst) || y.legsFor - x.legsFor || seedOf.get(x.id) - seedOf.get(y.id));
}

const current = (t) => t.rounds.at(-1);

/** Meldet das Ergebnis eines Spiels der aktuellen Runde. result: { winner: id, legs: [la, lb] (gesamt), sets?: [sa, sb] }. */
export function reportMatch(t, index, result) {
  const m = current(t).matches[index];
  if (!m || m.winner !== null) throw new Error('Spiel nicht offen');
  if (result.winner !== m.a && result.winner !== m.b) throw new Error('Sieger gehört nicht zum Spiel');
  m.winner = result.winner;
  m.legs = result.legs;
  m.score = current(t).fmt.setsToWin > 1 ? result.sets : result.legs;
}

/** Spielt ein offenes Spiel schnell (KI oder „Simulieren“). players: id → Spieler. */
function playQuick(t, m, getPlayer, rng) {
  const r = quickMatch([getPlayer(m.a), getPlayer(m.b)], current(t).fmt, rng, { firstThrower: rng.int(2) });
  reportMatchRef(t, m, { winner: r.winner === 0 ? m.a : m.b, legs: r.legsTotal, sets: r.sets });
}
function reportMatchRef(t, m, result) {
  m.winner = result.winner; m.legs = result.legs;
  m.score = current(t).fmt.setsToWin > 1 ? result.sets : result.legs;
}

/** Spielt das offene Spiel des Menschen schnell (Button „Simulieren“). */
export function simulatePending(t, getPlayer, humanId) {
  const idx = pendingIndex(t, humanId);
  if (idx < 0) return;
  const rng = createRng((t.seed ^ Math.imul(t.rounds.length, 0x9e3779b1) ^ 0xa5a5) >>> 0);
  playQuick(t, current(t).matches[idx], getPlayer, rng);
}

function pendingIndex(t, humanId) {
  if (!humanId || t.done) return -1;
  return current(t).matches.findIndex((m) => m.winner === null && (m.a === humanId || m.b === humanId));
}

/** Das offene Spiel des Menschen oder null: { index, a, b, fmt, round, tournament }. */
export function pendingMatch(t, humanId) {
  const index = pendingIndex(t, humanId);
  if (index < 0) return null;
  const m = current(t).matches[index];
  return { index, a: m.a, b: m.b, fmt: current(t).fmt, round: current(t).name, tournament: t.name };
}

/**
 * Spielt alle KI-Spiele weiter und eröffnet Folgerunden, bis ein Spiel des Menschen offen ist oder das Turnier endet.
 * Verändert `t` direkt (Aufrufer klont bei Bedarf). Rückgabe: das offene Menschenspiel oder null.
 */
export function runTournament(t, getPlayer, humanId = null) {
  while (!t.done) {
    const round = current(t);
    const rng = createRng((t.seed ^ Math.imul(t.rounds.length, 0x9e3779b1)) >>> 0);
    for (const m of round.matches) {
      if (m.winner !== null || m.a === humanId || m.b === humanId) continue;
      playQuick(t, m, getPlayer, rng);
    }
    if (round.matches.some((m) => m.winner === null)) return pendingMatch(t, humanId);
    closeRound(t);
  }
  return null;
}

function closeRound(t) {
  const round = current(t);
  if (round.stage === 'ko') {
    const exitName = round.name;
    const koIndex = t.rounds.filter((r) => r.stage === 'ko').length - 1; // 0-basiert
    for (const m of round.matches) {
      if (m.bye) continue;
      const loser = m.winner === m.a ? m.b : m.a;
      t.exits[loser] = { text: exitName, ko: koIndex };
    }
    t.alive = round.matches.map((m) => m.winner);
    const played = t.rounds.filter((r) => r.stage === 'ko').length;
    if (t.alive.length === 1) return finish(t);
    if (t.stopAfter && played >= t.stopAfter) return finish(t);
    return openKo(t);
  }
  if (round.stage === 'groups') {
    const days = t.rounds.filter((r) => r.stage === 'groups').length;
    if (days < 3) return openGroupDay(t, days);
    const winners = [];
    const second = [];
    t.groups.forEach((_, gi) => {
      const table = standings(t, gi);
      winners.push(table[0].id); second.push(table[1].id);
      table.slice(2).forEach((r) => { t.exits[r.id] = { text: 'Gruppenphase', group: true }; });
    });
    const bracket = [];
    for (let k = 0; k < winners.length; k += 2) bracket.push(winners[k], second[k + 1], winners[k + 1], second[k]);
    t.alive = bracket;
    t.stage = 'ko';
    return openKo(t);
  }
  const days = t.rounds.length;
  if (days < roundRobin(t.entrants.length).length) return openLeagueDay(t, days);
  if (!t.playoff) return finish(t);
  // Play-offs wie in der Premier League: Platz 1 gegen 4, 2 gegen 3, dann das Finale (Legs nach t.legs)
  const [a, b, c, d] = standings(t).map((r) => r.id);
  t.alive = [a, d, b, c];
  t.koRounds = 2;
  t.stage = 'ko';
  return openKo(t);
}

function finish(t) {
  const prizes = {};
  const pr = t.prizes;
  const give = (id, amount) => { if (amount) prizes[id] = (prizes[id] ?? 0) + amount; };
  let winner = null;
  let finalist = null;
  let survivors = null;
  if (t.kind === 'league') {
    const table = standings(t);
    let order = table.map((r) => r.id);
    if (t.playoff) { // Platz 1/2 aus dem Finale, 3/4 die Halbfinalverlierer nach Ligaplatz, danach die Tabelle
      const final = current(t).matches[0];
      const w = final.winner;
      const f = final.a === w ? final.b : final.a;
      const semis = order.filter((id) => t.exits[id]?.ko === 0);
      order = [w, f, ...semis, ...order.filter((id) => id !== w && id !== f && !semis.includes(id))];
    }
    order.forEach((id, i) => { give(id, pr.places?.[i] ?? pr.places?.at(-1) ?? 0); t.exits[id] = { text: t.playoff && i === 0 ? 'Sieger' : t.playoff && i === 1 ? 'Finale' : t.playoff && i < 4 ? `Halbfinale (Platz ${i + 1})` : `Platz ${i + 1}` }; });
    winner = order[0]; finalist = order[1];
  } else {
    const final = current(t);
    const complete = t.alive.length === 1;
    for (const [id, e] of Object.entries(t.exits)) {
      if (e.group) give(id, pr.group ?? 0);
      else if (t.stopAfter && !complete) give(id, pr.exit?.[e.ko] ?? 0);
      else give(id, fromEnd(pr.fromEnd, t.koRounds - e.ko, 0));
    }
    if (complete) {
      winner = t.alive[0];
      finalist = final.matches[0].a === winner ? final.matches[0].b : final.matches[0].a;
      give(winner, pr.fromEnd?.[0] ?? 0);
      t.exits[winner] = { text: 'Sieger' };
    } else {
      survivors = [...t.alive];
      for (const id of survivors) { give(id, pr.survivor ?? 0); t.exits[id] = { text: 'Qualifiziert' }; }
    }
  }
  t.done = true;
  t.result = { winner, finalist, survivors, prizes };
}

/** Anzahl Spiele, die ein Teilnehmer im Turnier bestritten hat (für Anzeigen). */
export function matchesOf(t, id) {
  const out = [];
  for (const r of t.rounds) for (const m of r.matches) if (!m.bye && (m.a === id || m.b === id)) out.push({ round: r.name, ...m });
  return out;
}
