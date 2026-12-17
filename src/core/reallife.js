// Real-Life-Modus: Du wirfst am echten Board, die App führt Karriere, Welt und Gegner.
//  - Deine Aufnahmen (Score je 3 Darts) und Übungseinheiten werden protokolliert.
//  - Aus den Daten schätzt die App Scoring und Doppel (Bayes-Mischung aus deiner Selbsteinschätzung
//    und den echten Würfen, ältere Daten zählen weniger).
//  - Konstanz, Mental und Ausdauer sind nicht verlässlich aus Aufnahmen zu messen (siehe CONCEPT.md,
//    Abschnitt 9) und bleiben deine Selbsteinschätzung; sie spielen für den echten Wurf keine Rolle,
//    nur für „Simulieren“.
import { Match } from './match.js';
import { chooseAim } from './ai.js';
import { canCheckout } from './checkout.js';
import { computeStats } from './stats.js';

export const REAL_VERSION = 1;

// Kalibrierung aus der Matchsimulation (alle Attribute r, Konstanz 60, Mental 50, 120 Matches je Stufe):
// Match-Average und Doppelquote (Treffer je Doppelversuch) in Abhängigkeit vom Attribut.
export const AVG_TABLE = [[28.5, 15], [33.4, 25], [39.6, 35], [47.0, 45], [54.7, 55], [64.9, 65], [74.6, 75], [84.6, 85], [94.9, 95]];
export const DBL_TABLE = [[0.044, 15], [0.057, 25], [0.082, 35], [0.11, 45], [0.156, 55], [0.21, 65], [0.258, 75], [0.304, 85], [0.378, 95]];

export const PRIOR_DARTS = 240;   // Gewicht der Selbsteinschätzung (≈ 80 Aufnahmen)
export const PRIOR_TRIES = 25;    // … bei den Doppelversuchen
export const HALF_LIFE = 26;      // Wochen, nach denen Daten nur noch halb zählen
export const MAX_SESSIONS = 400;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Lineare Umkehrung der Tabelle (x → Attribut), an den Enden linear fortgesetzt, Ergebnis 5–100. */
export function interp(table, x) {
  const n = table.length;
  let i = 1;
  while (i < n - 1 && x > table[i][0]) i++;
  const [x0, y0] = table[i - 1];
  const [x1, y1] = table[i];
  return clamp(y0 + ((x - x0) / (x1 - x0)) * (y1 - y0), 5, 100);
}

export const ratingFromAverage = (avg) => interp(AVG_TABLE, avg);
export const ratingFromDoubles = (pct) => interp(DBL_TABLE, pct);

/** Neues Protokoll aus der Selbsteinschätzung: typischer 3-Dart-Average und Doppelquote (0–1). */
export function createReal({ avg = 45, dbl = 0.12, week = 0, short = false } = {}) {
  return { v: REAL_VERSION, start: week, prior: { avg: clamp(avg, 15, 110), dbl: clamp(dbl, 0.02, 0.5) }, sessions: [], short };
}

/** Schätzung aus Selbsteinschätzung + Sitzungen (neuere zählen mehr). */
export function estimate(real, week) {
  const w0 = (s) => Math.pow(0.5, Math.max(0, week - s) / HALF_LIFE);
  const wp = w0(real.start);
  let darts = PRIOR_DARTS * wp;
  let points = (PRIOR_DARTS * wp * real.prior.avg) / 3;
  let tries = PRIOR_TRIES * wp;
  let hits = PRIOR_TRIES * wp * real.prior.dbl;
  let rawDarts = 0;
  let rawTries = 0;
  for (const s of real.sessions) {
    const w = w0(s.week);
    darts += w * s.darts; points += w * s.points; tries += w * s.tries; hits += w * s.hits;
    rawDarts += s.darts; rawTries += s.tries;
  }
  const avg = (points / darts) * 3;
  const dbl = hits / tries;
  return { avg, dbl, scoring: ratingFromAverage(avg), doubles: ratingFromDoubles(dbl), rawDarts, rawTries, sessions: real.sessions.length };
}

/** Wertet eine Eingabe als Übungseinheit: Darts, erzielte Punkte (ohne Doppelversuche mitzählen ist egal), Doppelversuche, -treffer. */
export function practiceSession(week, { darts, points, tries = 0, hits = 0, c180 = 0 }) {
  const n = (v) => Math.max(0, Math.floor(Number(v) || 0));
  const d = n(darts);
  if (d < 3) throw new Error('Mindestens 3 Darts');
  const p = n(points);
  if (p > d * 60) throw new Error('Mehr als 60 Punkte pro Dart ist nicht möglich');
  const t = n(tries);
  const h = n(hits);
  if (h > t) throw new Error('Mehr Doppeltreffer als Doppelversuche');
  if (t > d) throw new Error('Mehr Doppelversuche als Darts');
  return { week, kind: 'practice', darts: d, points: p, tries: t, hits: h, c180: n(c180) };
}

/** Sitzung aus dem Spielerblock eines Matches (computeStats-Zeile des Menschen). */
export function matchSession(week, stats, extra = {}) {
  return {
    week, kind: 'match', darts: stats.darts, points: stats.points, tries: stats.doubleAttempts, hits: stats.doubleHits,
    c180: stats.c180, ...extra,
  };
}

export function addSession(real, session) {
  return { ...real, sessions: [...real.sessions, session].slice(-MAX_SESSIONS) };
}

/** Spieler mit den geschätzten Werten; Konstanz, Mental, Ausdauer bleiben unverändert. */
export function applyReal(player, real, week) {
  const e = estimate(real, week);
  const r = (v) => Math.round(v * 10) / 10;
  return {
    ...player,
    ratings: { ...player.ratings, scoring: r(e.scoring), doubles: r(e.doubles), checkout: r(clamp((e.doubles + e.scoring) / 2, 5, 100)) },
    formTrend: 0, fatigue: 0, injuredWeeks: 0,
  };
}

/** Sitzung ins Protokoll und die Werte des Spielers neu schätzen. */
export function recordSession(career, session) {
  const real = addSession(career.real, session);
  return { ...career, real, player: applyReal(career.player, real, career.week) };
}

/** Eine Woche weiter ohne simuliertes Training: nur Alter und Zeit. */
export function advanceRealWeek(career) {
  const player = { ...career.player, age: career.player.age + 1 / 52, fatigue: 0, injuredWeeks: 0 };
  const week = career.week + 1;
  return { ...career, week, player: applyReal(player, career.real, week) };
}

/** Kürzeres Format für Real-Life (Zeitbudget): Legs (und Sätze) werden gerundet halbiert. */
export function scaleFormat(format, short) {
  if (!short) return format;
  const half = (n) => Math.max(1, Math.ceil(n / 2));
  return { ...format, setsToWin: format.setsToWin > 1 ? half(format.setsToWin) : 1, legsToWinSet: half(format.legsToWinSet) };
}

// ---- Match mit eingetippten Aufnahmen --------------------------------------------------------

// Mit drei Darts nicht erreichbare Aufnahme-Scores
export const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

/**
 * Wie `Match`, aber der Mensch (Index 0) trägt seine Aufnahmen per Hand ein; der Gegner wirft über das Wurfmodell.
 * Statistik (Average, Doppelquote, 180er) kommt aus denselben Aufnahmen wie im simulierten Match.
 */
export class RealMatch extends Match {
  /** Gültig? Gibt null oder einen Fehlertext zurück. */
  checkVisit(score, { darts = 3 } = {}) {
    if (this.finished) return 'Das Match ist beendet';
    if (this.current !== 0) return 'Der Gegner ist dran';
    if (!Number.isInteger(score) || score < 0 || score > 180) return 'Score 0–180';
    if (IMPOSSIBLE.has(score)) return `${score} ist mit drei Darts nicht möglich`;
    const rest = this.remaining[0];
    if (score === rest && !canCheckout(rest, clampInt(darts, 1, 3))) return `${rest} lässt sich mit ${clampInt(darts, 1, 3)} Darts nicht beenden`;
    return null;
  }

  /**
   * Eine Aufnahme des Menschen. score = Punkte der Aufnahme; trifft er genau den Rest, ist es das Finish
   * (`darts` = benötigte Darts). Überwirft er (unter 0 oder Rest 1), zählt die Aufnahme als Bust (0 Punkte).
   * doubleTries = Darts, die auf ein Doppel gingen (inkl. Finish-Dart).
   */
  enterVisit(score, { darts = 3, doubleTries = 0 } = {}) {
    const err = this.checkVisit(score, { darts });
    if (err) throw new Error(err);
    const p = 0;
    const rest = this.remaining[p];
    const bust = score > rest || rest - score === 1;
    const checkout = !bust && score === rest;
    const n = checkout ? clampInt(darts, 1, 3) : 3;
    const k = clampInt(checkout ? Math.max(1, doubleTries) : doubleTries, 0, n);
    const ds = [];
    for (let i = 0; i < n; i++) {
      const attempt = i >= n - k;
      ds.push({ before: attempt ? 40 : 501, hit: { score: 0, label: '–' }, checkout: checkout && i === n - 1, manual: true });
    }
    const record = {
      player: p, set: this.setIndex, legNumber: this.legNumber, legStart: this.startScore, start: rest,
      darts: ds, bust, checkout, score: bust ? 0 : score, manual: true, shown: score,
    };
    if (!bust && !checkout) this.remaining[p] = rest - score;
    this.turns.push(record);
    this.lastTurn = record;
    const event = { player: p, turnEnded: true, turn: record, legWon: false, setWon: false, matchWon: false };
    if (checkout) {
      this.remaining[p] = 0;
      this._finishLeg(event, p);
    } else {
      this._startTurn(1 - p);
    }
    this.lastEvent = event;
    return event;
  }

  /** Der Gegner wirft eine komplette Aufnahme (bis zu 3 Darts). Rückgabe: seine Darts und das Aufnahme-Ergebnis. */
  opponentVisit() {
    if (this.finished || this.current !== 1) return null;
    const darts = [];
    let last = null;
    while (!this.finished && this.current === 1) {
      const ev = this.throwAt(chooseAim(this).point);
      darts.push(ev.dart);
      last = ev;
      if (ev.turnEnded) break;
    }
    return { darts, turn: last.turn, legWon: last.legWon, matchWon: last.matchWon };
  }

  /** Führt Gegneraufnahmen aus, bis der Mensch wieder dran ist oder das Match endet. */
  runOpponent() {
    const visits = [];
    while (!this.finished && this.current === 1) visits.push(this.opponentVisit());
    return visits;
  }

  toJSON() { return { ...super.toJSON(), real: true }; }

  static fromJSON(d) {
    const m = Match.fromJSON(d);
    Object.setPrototypeOf(m, RealMatch.prototype);
    return m;
  }
}

const clampInt = (v, lo, hi) => clamp(Math.floor(Number(v) || 0), lo, hi);

/** Aus beendetem Match: Statistik des Menschen. */
export const humanStats = (match) => computeStats(match.turns, 2)[0];
