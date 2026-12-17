// Turnierkalender (Phase 4): welche Turniere in welcher Woche laufen, wer teilnehmen darf und wie die
// Felder entstehen. Reine Logik. Ein Jahr hat 52 Wochen; Woche 0 ist die erste Woche des Jahres.
//
// Prioritätsprinzip: Ein Spieler tritt pro Woche höchstens einmal an. Die Turniere werden in der
// Reihenfolge ihrer Bedeutung besetzt (WM zuerst), niedrigere Turniere bekommen, wer übrig ist.
// Der Mensch startet nur dort, wo er sich angemeldet hat (und teilnahmeberechtigt ist).
import { createRng } from './rng.js';

export const YEAR = 52;
export const RANK_CARDS = 64;     // Tourkarten über die Geldrangliste (Rang 1–64, wie die Top 64 der PDC-Order-of-Merit) …
export const CARD_WEEKS = 104;    // … dazu Q-School-Karten, zwei Jahre gültig (2 × 16 je Jahr, bis zu 64 aktiv): zusammen höchstens 128
export const yearWeek = (week) => ((week % YEAR) + YEAR) % YEAR;

// Preisgelder (Pfund) nach den echten PDC-Tabellen, siehe CONCEPT.md Abschnitt 7 (Quellen und Saison je Wert).
// Zuordnung: WM = PDC-WM 2026/27, Grand Slam = Grand Slam 2025, Matchplay = World Matchplay 2025, Premier Open = World Grand Prix 2025,
// Pro Open = Players Championship 2026, Liga = Premier League 2025 (zählt nicht für die Order of Merit), Challenge Cup = Challenge Tour 2026.
const PRO_FROM_END = [15000, 10000, 6500, 4000, 3000, 2000, 1250, 0];

/**
 * Turniervorlagen. pick: 'top' (Bestplatzierte), 'pro' (Kartenbesitzer zuerst), 'draw' (Auslosung),
 * 'worlds' (alle Berechtigten). legs/sets: nach Abstand zum Finale (0 = Finale). Preisgeld siehe tournament.js.
 */
export const EVENTS = {
  worlds: { id: 'worlds', name: 'Weltmeisterschaft', short: 'WM', tier: 5, kind: 'ko', size: 64, pick: 'worlds', legs: [3], sets: [7, 6, 5, 4, 4, 3], twoClear: true,
    entry: 'Rang 1–32 oder über die WM-Qualifikation', prizes: { fromEnd: [1000000, 400000, 200000, 100000, 60000, 35000, 25000] } },
  grandslam: { id: 'grandslam', name: 'Grand Slam', short: 'GS', tier: 4, kind: 'groups', size: 32, pick: 'top', groupLegs: 5, legs: [16, 16, 13, 10],
    entry: 'Rang 1–32', prizes: { group: 5000, fromEnd: [150000, 70000, 50000, 25000, 12500] } },
  league: { id: 'league', name: 'Liga der Besten', short: 'Liga', tier: 4, kind: 'league', size: 8, pick: 'top', leagueLegs: 6, playoff: true, legs: [11, 10],
    entry: 'Rang 1–8 (zählt nicht für die Order of Merit)', ranking: false, prizes: { places: [275000, 125000, 85000, 85000, 60000, 60000, 60000, 60000] } },
  matchplay: { id: 'matchplay', name: 'Matchplay-Meisterschaft', short: 'Matchplay', tier: 4, kind: 'ko', size: 32, pick: 'top', legs: [18, 17, 16, 11, 10],
    entry: 'Rang 1–32', prizes: { fromEnd: [200000, 100000, 50000, 30000, 15000, 10000] } },
  premier: { id: 'premier', name: 'Premier Open', short: 'Premier', tier: 3, kind: 'ko', size: 32, pick: 'top', legs: [10, 9, 8, 7, 6],
    entry: 'Rang 1–32', prizes: { fromEnd: [120000, 60000, 40000, 25000, 15000, 7500] } },
  quali: { id: 'quali', name: 'WM-Qualifikation', short: 'WM-Quali', tier: 2, kind: 'ko', size: 128, pick: 'top', legs: [6], stopAfter: 2,
    entry: 'Rang 33 bis ca. 160 (nur ohne WM-Platz); die 32 Sieger der zweiten Runde fahren zur WM', prizes: { exit: [0, 1000], survivor: 2000 } },
  pro: { id: 'pro', name: 'Pro Open', short: 'Pro Open', tier: 2, kind: 'ko', size: 128, pick: 'pro', legs: [9, 8, 7, 6, 6, 5, 5],
    entry: 'Tourkarte (oder Rang bis 150)', prizes: { fromEnd: PRO_FROM_END } },
  qschool: { id: 'qschool', name: 'Q-School', short: 'Q-School', tier: 1, kind: 'ko', size: 128, pick: 'draw', legs: [6, 6, 6, 5, 5], stopAfter: 3,
    entry: 'ohne Tourkarte; die 16 Spieler der Runde der letzten 16 erhalten eine Tourkarte für zwei Jahre', prizes: { exit: [0, 500, 1000], survivor: 2000 } },
  challenge: { id: 'challenge', name: 'Challenge Cup', short: 'Challenge', tier: 1, kind: 'ko', size: 64, pick: 'top', legs: [6, 6, 5, 5, 4, 4],
    entry: 'ohne Tourkarte, Rang bis 220', prizes: { fromEnd: [3000, 2000, 1000, 500, 250, 150, 100] } },
  amateur: { id: 'amateur', name: 'Amateur Open', short: 'Amateur', tier: 0, kind: 'ko', size: 64, pick: 'draw', legs: [5, 5, 4, 4, 3, 3],
    entry: 'ohne Tourkarte', prizes: { fromEnd: [2000, 1000, 500, 250, 120, 60] } },
};

export const PRIORITY = ['worlds', 'grandslam', 'matchplay', 'league', 'premier', 'quali', 'pro', 'qschool', 'challenge', 'amateur'];
export const TIER_NAMES = ['Amateur', 'Nachwuchs', 'Profi', 'Premier', 'Major', 'Weltmeisterschaft'];

/** IDs der Turniere einer Woche, in Besetzungsreihenfolge. */
export function weekEvents(week) {
  const w = yearWeek(week);
  const on = new Set();
  if (w === 51) on.add('worlds');
  else {
    on.add('amateur');
    if (w % 2 === 0) on.add('challenge');
    if (w !== 49) on.add('pro');
    if (w === 1 || w === 27) on.add('qschool');
    if (w === 49) on.add('quali');
    if (w === 20) on.add('grandslam');
    if (w === 30) on.add('league');
    if (w === 26) on.add('matchplay');
    if ([8, 16, 24, 36, 44].includes(w)) on.add('premier');
  }
  return PRIORITY.filter((id) => on.has(id));
}

/** Teilnahmeberechtigung nach Rang / Karte / WM-Platz: { ok, reason }. */
export function eligibility(ev, { rank, card, qualified }, human = true) {
  const no = (reason) => ({ ok: false, reason });
  const yes = { ok: true, reason: '' };
  switch (ev.id) {
    case 'worlds': return rank <= 32 || qualified ? yes : no('Rang 1–32 oder WM-Qualifikation nötig');
    // KI-Spieler rücken bei Ausfällen bis zu einigen Rängen nach, der Mensch braucht den Rang im Eintrag
    case 'grandslam': return rank <= (human ? 32 : 48) ? yes : no('nur Rang 1–32');
    case 'league': return rank <= (human ? 8 : 12) ? yes : no('nur Rang 1–8');
    case 'matchplay':
    case 'premier': return rank <= (human ? 32 : 48) ? yes : no('nur Rang 1–32');
    case 'quali': return rank > 32 && !qualified && (card || rank <= 300) ? yes : no(qualified ? 'schon für die WM qualifiziert' : rank <= 32 ? 'als Top 32 direkt für die WM gesetzt' : 'Rang 300 oder besser nötig');
    case 'pro': return card || rank <= 150 ? yes : no('Tourkarte oder Rang 150 nötig');
    case 'qschool': return !card ? yes : no('nur ohne Tourkarte');
    case 'challenge': return !card && rank <= 220 ? yes : no(card ? 'nur ohne Tourkarte' : 'Rang 220 oder besser nötig');
    case 'amateur': return !card ? yes : no('nur ohne Tourkarte');
    default: return no('unbekannt');
  }
}

const shuffle = (arr, rng) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Feldgröße, die das Format zulässt (Gruppen: 4·2^k, Liga ≥ 4, K.-o. ≥ 8); 0 = Turnier fällt aus. */
function fitSize(ev, n) {
  if (ev.kind === 'groups') { let s = 8; while (s * 2 <= n) s *= 2; return n >= 8 ? s : 0; }
  if (ev.kind === 'league') return n >= 4 ? Math.min(n, ev.size) : 0;
  return n >= 8 ? n : 0;
}

/** Setzung: nach Rang sortieren, bei K.-o. nur die Besten gesetzt, der Rest wird gelost. */
function seedField(ev, rows, rng) {
  const sorted = [...rows].sort((a, b) => a.rank - b.rank);
  if (ev.kind !== 'ko') return sorted;
  const seeded = Math.max(2, Math.min(16, Math.floor(sorted.length / 8)));
  return [...sorted.slice(0, seeded), ...shuffle(sorted.slice(seeded), rng)];
}

/**
 * Besetzt alle Turniere einer Woche.
 * table: Rangliste mit Karten ([{ rank, id, tourCard }]), players: alle Spieler (mit injuredWeeks, human),
 * humanEntry: ID des Turniers, für das sich der Mensch angemeldet hat (oder null), qualified: Set der WM-Qualifizierten.
 * Rückgabe: [{ ev, entrants: [id…] (nach Setzung) }].
 */
export function assignFields({ week, seed, table, players, humanEntry = null, qualified = new Set() }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const rows = table.filter((r) => byId.has(r.id)).map((r) => ({ ...r, p: byId.get(r.id), q: qualified.has(r.id) }));
  const used = new Set();
  const out = [];
  PRIORITY.forEach((evId) => {
    if (!weekEvents(week).includes(evId)) return;
    const ev = EVENTS[evId];
    const rng = createRng((seed ^ Math.imul(week + 1000, 0x85ebca6b) ^ Math.imul(PRIORITY.indexOf(evId) + 1, 0xc2b2ae35)) >>> 0);
    const ok = (r) => !used.has(r.id) && r.p.injuredWeeks === 0 && eligibility(ev, { rank: r.rank, card: r.tourCard, qualified: r.q }, !!r.p.human).ok;
    const human = rows.find((r) => r.p.human);
    const humanIn = human && humanEntry === evId && ok(human) ? human : null;
    let pool = rows.filter((r) => !r.p.human && ok(r));
    if (ev.pick === 'pro') pool = [...pool.filter((r) => r.tourCard), ...pool.filter((r) => !r.tourCard)];
    else if (ev.pick === 'draw') pool = shuffle(pool, rng);
    const room = ev.size - (humanIn ? 1 : 0);
    let field = [...pool.slice(0, room), ...(humanIn ? [humanIn] : [])];
    const size = fitSize(ev, field.length);
    if (!size) return;
    if (size < field.length) { // Gruppenformat: überzählige (schlechtest gesetzte) streichen, der Mensch bleibt
      const keep = [...field].sort((a, b) => (a.p.human ? -1 : b.p.human ? 1 : a.rank - b.rank)).slice(0, size);
      field = keep;
    }
    const entrants = seedField(ev, field, rng).map((r) => r.id);
    entrants.forEach((id) => used.add(id));
    out.push({ ev, entrants });
  });
  return out;
}

/** Stufe nach Weltranglistenplatz (für Anzeigen). */
export function stageOf(rank) {
  return rank <= 16 ? 'Weltspitze' : rank <= 128 ? 'Profi' : rank <= 220 ? 'Semiprofi' : 'Amateur';
}

const toWin = (n) => `first to ${n}`;
/** Kurzbeschreibung des Spielmodus einer Turniervorlage, z. B. für die Oberfläche. */
export function describeFormat(ev) {
  const rounds = (n) => Math.max(1, Math.round(Math.log2(n)));
  const range = (arr, count, unit) => {
    const at = (d) => arr[Math.min(d, arr.length - 1)];
    const first = at(count - 1);
    const last = at(0);
    return first === last ? `${toWin(last)} ${unit}` : `${toWin(first)} ${unit} in Runde 1, ${toWin(last)} im Finale`;
  };
  const sets = ev.sets && ev.sets.some((x) => x > 1);
  const ko = (n) => (sets ? `Sätze: ${range(ev.sets, rounds(n), 'Sätze')}, je Satz ${toWin(ev.legs[0])} Legs${ev.twoClear ? ', Entscheidungssatz mit zwei Legs Vorsprung' : ''}` : `Legs: ${range(ev.legs, rounds(n), 'Legs')}`);
  if (ev.kind === 'groups') return `Gruppen à 4 (${toWin(ev.groupLegs)} Legs), die ersten zwei weiter; K.-o.: ${range(ev.legs, rounds(ev.size / 2), 'Legs')}`;
  if (ev.kind === 'league') return `Jeder gegen jeden (${toWin(ev.leagueLegs)} Legs)${ev.playoff ? `, Play-offs der Top 4: Halbfinale ${toWin(ev.legs[1])}, Finale ${toWin(ev.legs[0])} Legs` : ''}`;
  const stop = ev.stopAfter ? `, nur ${ev.stopAfter} Runden` : '';
  return `K.-o.; ${ko(ev.size)}${stop}`;
}

const KO_LABELS = ['Sieger', 'Finale', 'Halbfinale', 'Viertelfinale', 'Letzte 16', 'Letzte 32', 'Letzte 64', 'Letzte 128'];
/** Preisgeldtabelle eines Turniers zum Anzeigen: [{ label, amount }], von oben nach unten. */
export function prizeTable(ev) {
  const pr = ev.prizes ?? {};
  const out = [];
  if (pr.places) pr.places.forEach((a, i) => out.push({ label: `Platz ${i + 1}`, amount: a }));
  if (pr.fromEnd) pr.fromEnd.forEach((a, i) => out.push({ label: KO_LABELS[i] ?? `Runde ${i}`, amount: a }));
  if (pr.group) out.push({ label: 'Gruppenphase ausgeschieden', amount: pr.group });
  if (pr.exit) pr.exit.forEach((a, i) => { if (a) out.push({ label: `Ausgeschieden in Runde ${i + 1}`, amount: a }); });
  if (pr.survivor) out.push({ label: 'Qualifiziert', amount: pr.survivor });
  return out;
}
