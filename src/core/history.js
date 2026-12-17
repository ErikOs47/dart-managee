// Historie und Rekorde (reine Logik): Matchliste der Karriere, Bestwerte, Bilanz gegen Gegner, Verlauf der Werte.
import { estimate } from './reallife.js';

export const MAX_MATCHES = 1500;
export const RIVAL_MEETINGS = 3; // ab so vielen Duellen gilt ein Gegner als Rivale

/**
 * Ein Match für die Chronik. `stats` (optional) = Statistikzeile des Menschen (computeStats): Average, Doppel, 180er, Finish, Bestleg.
 * `ctx`: { ev, round, friendly, real }.
 */
export function makeMatchRecord({ week, opp, name, won, legs, stats = null, ev = '', round = '', friendly = false, real = false }) {
  const r = { week, opp, name, won: !!won, legs: [legs[0], legs[1]], ev, round, friendly, real };
  if (stats && stats.darts > 0) {
    r.darts = stats.darts;
    r.avg = Math.round((stats.points / stats.darts) * 3 * 100) / 100;
    r.tries = stats.doubleAttempts;
    r.hits = stats.doubleHits;
    r.pts = stats.points;
    r.c180 = stats.c180;
    r.c140 = stats.c140;
    r.c100 = stats.c100;
    r.f3p = stats.first3Points ?? 0; r.f3v = stats.first3Visits ?? 0;   // erste Aufnahme je Leg: Punkte und Anzahl
    r.f9p = stats.first9Points ?? 0; r.f9d = stats.first9Darts ?? 0;   // erste 9 Darts je Leg: Punkte und Darts
    r.hf = stats.highestFinish;
    r.bl = stats.bestLeg;
  }
  return r;
}

export function recordMatch(career, rec) {
  return { ...career, matches: [...(career.matches ?? []), rec].slice(-MAX_MATCHES) };
}

/** Bestwerte aus der Matchliste (nur Matches mit Würfen zählen für Average-/Finish-Rekorde). */
export function recordsOf(matches = []) {
  const out = { played: matches.length, won: 0, lost: 0, winRate: null, bestAvg: null, highestFinish: null, bestLeg: null, most180: null, total180: 0, totalDarts: 0, longestStreak: 0, streak: 0 };
  let run = 0;
  for (const m of matches) {
    if (m.won) { out.won++; run++; out.longestStreak = Math.max(out.longestStreak, run); } else { out.lost++; run = 0; }
    out.total180 += m.c180 ?? 0;
    out.totalDarts += m.darts ?? 0;
    if (m.avg !== undefined && m.darts >= 30 && (!out.bestAvg || m.avg > out.bestAvg.value)) out.bestAvg = { value: m.avg, week: m.week, name: m.name };
    if (m.hf && (!out.highestFinish || m.hf > out.highestFinish.value)) out.highestFinish = { value: m.hf, week: m.week, name: m.name };
    if (m.bl && (!out.bestLeg || m.bl < out.bestLeg.value)) out.bestLeg = { value: m.bl, week: m.week, name: m.name };
    if (m.c180 && (!out.most180 || m.c180 > out.most180.value)) out.most180 = { value: m.c180, week: m.week, name: m.name };
  }
  out.streak = run;
  out.winRate = out.played ? out.won / out.played : null;
  return out;
}

/** Bilanz gegen einzelne Gegner, meistgespielte zuerst. */
export function headToHead(matches = []) {
  const by = new Map();
  for (const m of matches) {
    if (!m.opp) continue;
    const e = by.get(m.opp) ?? { id: m.opp, name: m.name, played: 0, won: 0, lost: 0, legsFor: 0, legsAgainst: 0, last: null, form: [] };
    e.name = m.name;
    e.played++;
    if (m.won) e.won++; else e.lost++;
    e.legsFor += m.legs[0]; e.legsAgainst += m.legs[1];
    e.last = m;
    e.form.push(m.won ? 'S' : 'N');
    by.set(m.opp, e);
  }
  return [...by.values()]
    .map((e) => ({ ...e, form: e.form.slice(-5).join(''), rival: e.played >= RIVAL_MEETINGS }))
    .sort((a, b) => b.played - a.played || b.won - a.won);
}

/** Die letzten n Matches, neueste zuerst. */
export const recent = (matches = [], n = 10) => matches.slice(-n).reverse();

/** Titel (gewonnene Turniere) aus den Welt-Ergebnissen. */
export function titlesOf(results = [], humanId = 'me') {
  return results.filter((r) => r.winnerId === humanId && r.tier >= 1).map((r) => ({ week: r.week, name: r.name, prize: r.human?.prize ?? 0 }));
}

/**
 * Verlauf des geschätzten Averages und der Doppelquote über die Wochen (Real-Life): an jeder Woche mit Daten die
 * Schätzung aus allen Sitzungen bis dahin. Dazu die Roh-Averages der einzelnen Matches.
 */
export function trendOf(real, matches = []) {
  if (!real) return { points: [], dots: [] };
  const weeks = [...new Set(real.sessions.map((s) => s.week))].sort((a, b) => a - b);
  const points = weeks.map((w) => {
    const e = estimate({ ...real, sessions: real.sessions.filter((s) => s.week <= w) }, w);
    return { week: w, avg: e.avg, dbl: e.dbl, known: e.known };
  }).filter((p) => p.known);
  const dots = matches.filter((m) => m.avg !== undefined && m.darts >= 30).map((m) => ({ week: m.week, avg: m.avg, won: m.won }));
  return { points, dots };
}
