// "Meine Karriere": Statistiken aus der Matchchronik für Zeiträume. Reine Logik.
// Quelle sind die Match-Datensätze (history.js). Ältere Datensätze ohne erste Aufnahme/erste 9 Darts
// zählen dort nicht mit; `known` gibt an, aus wie vielen Matches ein Wert stammt.
import { YEAR } from './calendar.js';

export const PERIODS = [
  { id: '4w', label: 'Letzte 4 Wochen', weeks: 4 },
  { id: '13w', label: 'Letzte 13 Wochen', weeks: 13 },
  { id: 'season', label: 'Diese Saison' },
  { id: '52w', label: 'Letzte 52 Wochen', weeks: 52 },
  { id: 'all', label: 'Gesamt' },
];
export const KINDS = [
  { id: 'all', label: 'Alle Matches' },
  { id: 'tour', label: 'Turniere' },
  { id: 'liga', label: 'Pub-Liga' },
  { id: 'exhib', label: 'Exhibitions' },
  { id: 'train', label: 'Training' },
];

export const kindOf = (m) => (m.ev === 'Pub-Liga' ? 'liga' : !m.friendly ? 'tour' : m.ev === 'Exhibition' ? 'exhib' : 'train');
export const seasonOf = (week) => Math.floor(week / YEAR) + 1;

/** Matches im Zeitraum (nach aktueller Woche `week`), optional nur eine Art. offset: Fenster davor (für den Vergleich). */
export function select(matches, { week, period = 'all', kind = 'all', previous = false }) {
  const p = PERIODS.find((x) => x.id === period) ?? PERIODS.at(-1);
  let lo = -Infinity;
  let hi = Infinity;
  if (p.weeks) { hi = week - (previous ? p.weeks : 0); lo = hi - p.weeks; }      // (lo, hi], Woche der letzten Matches ist week
  else if (p.id === 'season') { const s0 = Math.floor(week / YEAR) * YEAR; lo = previous ? s0 - YEAR - 1 : s0 - 1; hi = previous ? s0 - 1 : Infinity; }
  // Matches tragen die Woche, in der sie gespielt wurden (career.week); (lo, hi] mit ganzzahligen Wochen
  return matches.filter((m) => m.week > lo && m.week <= (hi === Infinity ? Infinity : hi) && (kind === 'all' || kindOf(m) === kind));
}

const div = (a, b) => (b > 0 ? a / b : null);

/** Kennzahlen aus einer Matchliste. */
export function aggregate(ms) {
  const withThrows = ms.filter((m) => m.darts > 0);
  const pts = (m) => m.pts ?? ((m.avg * m.darts) / 3);
  let darts = 0, points = 0, tries = 0, hits = 0, c180 = 0, c140 = 0, c100 = 0, f3p = 0, f3v = 0, f9p = 0, f9d = 0, f3known = 0, hf = 0, bl = null;
  for (const m of withThrows) {
    darts += m.darts; points += pts(m); tries += m.tries ?? 0; hits += m.hits ?? 0;
    c180 += m.c180 ?? 0; c140 += m.c140 ?? 0; c100 += m.c100 ?? 0;
    if (m.f3v > 0) { f3p += m.f3p; f3v += m.f3v; f9p += m.f9p; f9d += m.f9d; f3known++; }
    hf = Math.max(hf, m.hf ?? 0);
    if (m.bl && (bl === null || m.bl < bl)) bl = m.bl;
  }
  const won = ms.filter((m) => m.won).length;
  return {
    matches: ms.length, won, lost: ms.length - won, winRate: div(won, ms.length),
    legsFor: ms.reduce((a, m) => a + m.legs[0], 0), legsAgainst: ms.reduce((a, m) => a + m.legs[1], 0),
    withThrows: withThrows.length, darts,
    avg: div(points * 3, darts), dbl: div(hits, tries), tries, hits,
    c180, c140, c100,
    first3: div(f3p, f3v), first9: div(f9p * 3, f9d), known: f3known,
    highestFinish: hf || null, bestLeg: bl,
  };
}

/** Saison für Saison (neueste zuerst). */
export function bySeason(matches, kind = 'all') {
  const seasons = [...new Set(matches.map((m) => seasonOf(m.week)))].sort((a, b) => b - a);
  return seasons.map((s) => ({ season: s, ...aggregate(matches.filter((m) => seasonOf(m.week) === s && (kind === 'all' || kindOf(m) === kind))) }));
}

/** Verglichen mit dem vorherigen gleich langen Zeitraum: Differenz der Kennzahlen (null, wenn nicht vergleichbar). */
export function delta(cur, prev) {
  const d = (a, b) => (a === null || b === null ? null : a - b);
  return { avg: d(cur.avg, prev.avg), dbl: d(cur.dbl, prev.dbl), first3: d(cur.first3, prev.first3), first9: d(cur.first9, prev.first9) };
}
