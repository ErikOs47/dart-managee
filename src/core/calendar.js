// Turnierkalender: welche Turniere in welcher Woche laufen (Termine: season.js), wer teilnehmen darf und wie die
// Felder entstehen. Reine Logik. Ein Jahr hat 52 Wochen; Woche 0 ist die erste Woche des Jahres.
//
// Jede Woche hat zwei Plätze: unter der Woche ('mid', Players Championship) und Wochenende ('end', alles andere).
// Ein Spieler tritt je Platz höchstens einmal an. Die Turniere werden in der Reihenfolge ihrer Bedeutung besetzt
// (WM zuerst), niedrigere bekommen, wer übrig ist. Der Mensch startet nur dort, wo er sich angemeldet hat.
import { createRng } from './rng.js';
import { seasonWeek, seasonShows } from './season.js';

export const YEAR = 52;
export const RANK_CARDS = 64;     // Tourkarten über die Geldrangliste (Rang 1–64, wie die Top 64 der PDC-Order-of-Merit) …
export const CARD_WEEKS = 104;    // … dazu Q-School-Karten, zwei Jahre gültig (2 × 16 je Jahr, bis zu 64 aktiv): zusammen höchstens 128
export const yearWeek = (week) => ((week % YEAR) + YEAR) % YEAR;

// Preisgelder (Pfund) nach den echten PDC-Tabellen, siehe CONCEPT.md Abschnitt 7 und 7g (Quellen und Saison je Wert).
// Players Championships und Challenge Tour finden blockweise statt: Ein Block (2 bzw. 3 Turniere) ist hier ein Turnier mit dem Geld aller Tage.
const times = (n, arr) => arr.map((x) => x * n);
const PRO_FROM_END = times(2, [15000, 10000, 6500, 4000, 3000, 2000, 1250, 0]);

/**
 * Turniervorlagen. pick: 'top' (Bestplatzierte), 'pro' (Kartenbesitzer zuerst), 'euro' (Top 32, dazu geloste Kartenbesitzer),
 * 'draw' (Auslosung), 'worlds' (alle Berechtigten). legs/sets: nach Abstand zum Finale (0 = Finale). Preisgeld siehe tournament.js.
 */
export const EVENTS = {
  worlds: { id: 'worlds', name: 'Weltmeisterschaft', short: 'WM', tier: 5, kind: 'ko', size: 64, pick: 'worlds', legs: [3], sets: [7, 6, 5, 4, 4, 3], twoClear: true,
    entry: 'Rang 1–32 oder über die WM-Qualifikation', prizes: { fromEnd: [1000000, 400000, 200000, 100000, 60000, 35000, 25000] } },
  grandslam: { id: 'grandslam', name: 'Grand Slam of Darts', short: 'Grand Slam', tier: 4, kind: 'groups', size: 32, pick: 'top', groupLegs: 5, legs: [16, 16, 13, 10],
    entry: 'Rang 1–32', prizes: { group: 5000, fromEnd: [150000, 70000, 50000, 25000, 12500] } },
  matchplay: { id: 'matchplay', name: 'World Matchplay', short: 'Matchplay', tier: 4, kind: 'ko', size: 32, pick: 'top', legs: [18, 17, 16, 11, 10],
    entry: 'Rang 1–32', prizes: { fromEnd: [200000, 100000, 50000, 30000, 15000, 10000] } },
  grandprix: { id: 'grandprix', name: 'World Grand Prix', short: 'Grand Prix', tier: 4, kind: 'ko', size: 32, pick: 'top', legs: [10, 9, 8, 7, 6],
    entry: 'Rang 1–32', prizes: { fromEnd: [120000, 60000, 40000, 25000, 15000, 7500] } },
  eurochamp: { id: 'eurochamp', name: 'European Championship', short: 'EM', tier: 4, kind: 'ko', size: 32, pick: 'top', legs: [11, 11, 10, 10, 6],
    entry: 'Rang 1–32', prizes: { fromEnd: [150000, 80000, 50000, 35000, 20000, 7500] } },
  masters: { id: 'masters', name: 'World Masters', short: 'Masters', tier: 4, kind: 'ko', size: 32, pick: 'top', legs: [2], sets: [6, 5, 4, 4, 3],
    entry: 'Rang 1–32', prizes: { fromEnd: [100000, 50000, 30000, 17500, 10000, 5000] } },
  league: { id: 'league', name: 'Premier League', short: 'Premier League', tier: 4, kind: 'league', size: 8, pick: 'top', leagueLegs: 6, playoff: true, legs: [11, 10],
    entry: 'Rang 1–8 (zählt nicht für die Order of Merit)', ranking: false, prizes: { places: [275000, 125000, 85000, 85000, 60000, 60000, 60000, 60000] } },
  ukopen: { id: 'ukopen', name: 'UK Open', short: 'UK Open', tier: 4, kind: 'ko', size: 160, pick: 'pro', legs: [11, 11, 10, 10, 10, 10, 6],
    entry: 'Tourkarte oder Rang bis 160', prizes: { fromEnd: [120000, 60000, 35000, 20000, 12500, 7000, 3500, 1500, 0] } },
  euroopen: { id: 'euroopen', name: 'European Open', short: 'Euro Open', tier: 4, kind: 'ko', size: 160, pick: 'pro', legs: [11, 11, 10, 10, 10, 10, 6],
    entry: 'Tourkarte oder Rang bis 160', prizes: { fromEnd: [120000, 60000, 35000, 20000, 12500, 7000, 3500, 1500, 0] } },
  pcfinals: { id: 'pcfinals', name: 'Players Championship Finals', short: 'PC Finals', tier: 4, kind: 'ko', size: 128, pick: 'pro', legs: [11, 11, 10, 10, 6],
    entry: 'Tourkarte', prizes: { fromEnd: [130000, 70000, 40000, 27500, 15000, 7000, 4000, 2000] } },
  euro: { id: 'euro', name: 'European Tour', short: 'Euro Tour', tier: 3, kind: 'ko', size: 48, pick: 'euro', legs: [8, 7, 6],
    entry: 'Tourkarte; Rang 1–32 sicher, die übrigen KI-Plätze werden unter den Kartenbesitzern gelost', prizes: { fromEnd: [35000, 15000, 10000, 8000, 5000, 3500, 2000] } },
  quali: { id: 'quali', name: 'WM-Qualifikation', short: 'WM-Quali', tier: 2, kind: 'ko', size: 128, pick: 'top', legs: [6], stopAfter: 2,
    entry: 'Rang 33 bis ca. 160 (nur ohne WM-Platz); die 32 Sieger der zweiten Runde fahren zur WM', prizes: { exit: [0, 1000], survivor: 2000 } },
  pro: { id: 'pro', name: 'Players Championship', short: 'PC', tier: 2, slot: 'mid', kind: 'ko', size: 128, pick: 'pro', legs: [9, 8, 7, 6, 6, 5, 5],
    entry: 'Tourkarte (oder Rang bis 150). Ein Block sind in echt zwei Turniere an zwei Tagen: Hier spielst du eines um das Preisgeld beider', prizes: { fromEnd: PRO_FROM_END } },
  qschool: { id: 'qschool', name: 'Q-School', short: 'Q-School', tier: 1, kind: 'ko', size: 128, pick: 'draw', legs: [6, 5], stopAfter: 2,
    entry: 'ohne Tourkarte; wer zwei Runden übersteht (32 Spieler), erhält eine Tourkarte für zwei Jahre', prizes: { exit: [0, 500], survivor: 1000 } },
  challenge: { id: 'challenge', name: 'Challenge Tour', short: 'CT', tier: 1, kind: 'ko', size: 64, pick: 'top', legs: [6, 6, 5, 5, 4, 4],
    entry: 'ohne Tourkarte, Rang bis 220. Ein Block sind in echt drei Turniere an einem Wochenende: Hier spielst du eines um das Preisgeld aller drei', prizes: { fromEnd: times(3, [3000, 2000, 1000, 500, 250, 150, 100]) } },
  amateur: { id: 'amateur', name: 'Amateur Open', short: 'Amateur', tier: 0, kind: 'ko', size: 64, pick: 'draw', legs: [5, 5, 4, 4, 3, 3],
    entry: 'ohne Tourkarte (erfundenes Turnier, damit du jede Woche spielen kannst)', prizes: { fromEnd: [2000, 1000, 500, 250, 120, 60] } },
  // nur noch in der Chronik älterer Spielstände
  premier: { id: 'premier', name: 'Premier Open (bis zur Kalenderreform)', short: 'Premier', tier: 3, old: true, kind: 'ko', size: 32, pick: 'top', legs: [10, 9, 8, 7, 6],
    entry: 'wird nicht mehr ausgetragen', prizes: { fromEnd: [120000, 60000, 40000, 25000, 15000, 7500] } },
};

export const PRIORITY = ['worlds', 'grandslam', 'matchplay', 'grandprix', 'eurochamp', 'masters', 'league', 'ukopen', 'euroopen', 'pcfinals', 'euro', 'quali', 'pro', 'qschool', 'challenge', 'amateur'];
/** Platz in der Woche: 'mid' (unter der Woche) oder 'end' (Wochenende oder ganze Woche). */
export const slotOf = (evId) => EVENTS[evId]?.slot ?? 'end';
export const TIER_NAMES = ['Amateur', 'Nachwuchs', 'Profi', 'European Tour', 'Major', 'Weltmeisterschaft'];

/** IDs der Turniere einer Woche, in Besetzungsreihenfolge. Das Amateur Open läuft jede Woche außer bei der WM. */
export function weekEvents(week) {
  const on = new Set(seasonWeek(yearWeek(week)).map((x) => x.id));
  if (!on.has('worlds')) on.add('amateur');
  return PRIORITY.filter((id) => on.has(id));
}

/** Austragung eines Turniers in einer Woche: { title, short, place, day (0 = Montag), days, open }. */
export function eventInfo(week, evId) {
  const ev = EVENTS[evId];
  const x = seasonWeek(yearWeek(week)).find((e) => e.id === evId) ?? { title: ev.name, place: '', day: 5, days: 2, open: false };
  return { title: x.title, short: x.short ?? ev.short, place: x.place, day: x.day, days: x.days, open: x.open };
}
/** Termine der Woche, die im Spiel nicht gespielt werden: [{ title, place, day, days }]. */
export const weekShows = (week) => seasonShows(yearWeek(week));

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
    case 'grandprix':
    case 'eurochamp':
    case 'masters': return rank <= (human ? 32 : 48) ? yes : no('nur Rang 1–32');
    case 'ukopen':
    case 'euroopen': return card || rank <= (human ? 160 : 200) ? yes : no('Tourkarte oder Rang 160 nötig');
    case 'euro':
    case 'pcfinals': return card ? yes : no('nur mit Tourkarte');
    case 'quali': return rank > 32 && !qualified && (card || rank <= 300) ? yes : no(qualified ? 'schon für die WM qualifiziert' : rank <= 32 ? 'als Top 32 direkt für die WM gesetzt' : 'Rang 300 oder besser nötig');
    case 'pro': return card || rank <= 150 ? yes : no('Tourkarte oder Rang 150 nötig');
    case 'qschool': return !card ? yes : no('nur ohne Tourkarte');
    case 'challenge': return !card && rank <= 220 ? yes : no(card ? 'nur ohne Tourkarte' : 'Rang 220 oder besser nötig');
    case 'amateur': return !card ? yes : no('nur ohne Tourkarte');
    default: return no('unbekannt');
  }
}

const shuffle = (arr, rng) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Anmeldungen einer Woche als Liste (ältere Spielstände speichern eine einzelne ID). */
export const entryList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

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
 * humanEntry: IDs der Turniere, für die sich der Mensch angemeldet hat (Liste, eine ID oder null), qualified: Set der WM-Qualifizierten.
 * Rückgabe: [{ ev, entrants: [id…] (nach Setzung) }].
 */
export function assignFields({ week, seed, table, players, humanEntry = null, qualified = new Set() }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const rows = table.filter((r) => byId.has(r.id)).map((r) => ({ ...r, p: byId.get(r.id), q: qualified.has(r.id) }));
  const wanted = entryList(humanEntry);
  const usedIn = { mid: new Set(), end: new Set() };
  const out = [];
  PRIORITY.forEach((evId) => {
    if (!weekEvents(week).includes(evId)) return;
    const ev = EVENTS[evId];
    const used = usedIn[slotOf(evId)];
    const rng = createRng((seed ^ Math.imul(week + 1000, 0x85ebca6b) ^ Math.imul(PRIORITY.indexOf(evId) + 1, 0xc2b2ae35)) >>> 0);
    const ok = (r) => !used.has(r.id) && r.p.injuredWeeks === 0 && eligibility(ev, { rank: r.rank, card: r.tourCard, qualified: r.q }, !!r.p.human).ok;
    const human = rows.find((r) => r.p.human);
    const humanIn = human && wanted.includes(evId) && ok(human) ? human : null;
    let pool = rows.filter((r) => !r.p.human && ok(r));
    if (ev.pick === 'pro') pool = [...pool.filter((r) => r.tourCard), ...pool.filter((r) => !r.tourCard)];
    else if (ev.pick === 'euro') pool = [...pool.slice(0, 32), ...shuffle(pool.slice(32), rng)];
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
  if (pr.fromEnd) pr.fromEnd.forEach((a, i) => out.push({ label: i > 3 && ev.kind === 'ko' ? `Letzte ${Math.min(2 ** i, ev.size)}` : KO_LABELS[i] ?? `Runde ${i}`, amount: a }));
  if (pr.group) out.push({ label: 'Gruppenphase ausgeschieden', amount: pr.group });
  if (pr.exit) pr.exit.forEach((a, i) => { if (a) out.push({ label: `Ausgeschieden in Runde ${i + 1}`, amount: a }); });
  if (pr.survivor) out.push({ label: 'Qualifiziert', amount: pr.survivor });
  return out;
}
