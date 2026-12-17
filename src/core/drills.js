// Trainingsspiele (Übungen am echten Board). Reine Logik: Zustand + Funktionen, JSON-fest.
// Beide liefern eine Sitzung für das Real-Life-Protokoll (reallife.js).
//
//  - Scoring-Runde: SCORING_VISITS Aufnahmen frei auf Scoring (meist T20); gezählt werden Darts und Punkte → Average.
//  - Bob's 27: die Doppel D1 bis D20 mit je 3 Darts; gezählt werden Doppelversuche und -treffer → Doppelquote.
//    Bob's-Punkte: Start 27, Treffer auf Dn = + 2n je Treffer, kein Treffer = − 2n; bei ≤ 0 ist die Übung zu Ende.
//    Hinweis: Die Doppelquote hier ist ohne Finish-Druck und ohne Leg-Situation und fällt meist anders aus als im Match.

export const SCORING_VISITS = 20;
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

export const newScoring = () => ({ kind: 'scoring', visits: [] });
export function scoringAdd(st, score) {
  if (!Number.isInteger(score) || score < 0 || score > 180 || IMPOSSIBLE.has(score)) throw new Error('Ungültige Aufnahme');
  if (st.visits.length >= SCORING_VISITS) throw new Error('Runde ist beendet');
  return { ...st, visits: [...st.visits, score] };
}
export const scoringUndo = (st) => ({ ...st, visits: st.visits.slice(0, -1) });
export const scoringDone = (st) => st.visits.length >= SCORING_VISITS;
export function scoringStats(st) {
  const points = st.visits.reduce((a, b) => a + b, 0);
  const darts = st.visits.length * 3;
  return { darts, points, avg: darts ? (points / darts) * 3 : 0, c180: st.visits.filter((v) => v === 180).length, best: Math.max(0, ...st.visits) };
}
export function scoringSession(week, st) {
  const s = scoringStats(st);
  if (s.darts < 3) throw new Error('Mindestens eine Aufnahme');
  return { week, kind: 'drill', drill: 'scoring', darts: s.darts, points: s.points, tries: 0, hits: 0, c180: s.c180 };
}

export const newBobs = () => ({ kind: 'bobs27', score: 27, hits: [] });   // hits[i] = Treffer (0–3) auf D(i+1)
export const bobsTarget = (st) => st.hits.length + 1;
export const bobsDone = (st) => st.score <= 0 || st.hits.length >= 20;
export function bobsAdd(st, h) {
  if (!Number.isInteger(h) || h < 0 || h > 3) throw new Error('0 bis 3 Treffer');
  if (bobsDone(st)) throw new Error('Übung ist beendet');
  const d = bobsTarget(st);
  return { ...st, score: st.score + (h > 0 ? 2 * d * h : -2 * d), hits: [...st.hits, h] };
}
export const bobsUndo = (st) => {
  if (!st.hits.length) return st;
  const hits = st.hits.slice(0, -1);
  const d = hits.length + 1;
  const h = st.hits.at(-1);
  return { ...st, hits, score: st.score - (h > 0 ? 2 * d * h : -2 * d) };
};
export function bobsStats(st) {
  const tries = st.hits.length * 3;
  const hits = st.hits.reduce((a, b) => a + b, 0);
  return { tries, hits, quote: tries ? hits / tries : 0 };
}
export function bobsSession(week, st) {
  const s = bobsStats(st);
  if (s.tries < 3) throw new Error('Mindestens ein Doppel');
  return { week, kind: 'drill', drill: 'bobs27', dblOnly: true, darts: s.tries, points: 0, tries: s.tries, hits: s.hits, c180: 0 };
}
