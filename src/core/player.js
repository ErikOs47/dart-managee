// Spielerentwicklung (Phase 2): Attribute, Talent/Potenzial, Alterung, Erfahrung,
// Wochentraining und Erschöpfung. Reine Logik, deterministisch aus Zustand + Plan + RNG.
//
// Der Spielerzustand ist reines JSON (speicherbar):
//  { id, name, age (Jahre, Dezimal), talent (0–100), potential (Obergrenze je Attribut),
//    ratings: { scoring, doubles, checkout, consistency, mental, stamina },
//    experience (0–100), fatigue (0–100), injuredWeeks, style }
// Die Matchengine bekommt über toMatchPlayer() Werte und „Frische“ (energy = 100 − fatigue).
import { createRng } from './rng.js';

export const ATTRS = ['scoring', 'doubles', 'checkout', 'consistency', 'mental', 'stamina'];
export const ATTR_LABELS = {
  scoring: 'Scoring', doubles: 'Doppel', checkout: 'Checkout', consistency: 'Konstanz', mental: 'Mental', stamina: 'Ausdauer',
};
export const ACTIVITIES = [...ATTRS, 'rest'];
export const ACTIVITY_LABELS = { ...ATTR_LABELS, rest: 'Ruhe' };
export const SLOTS_PER_WEEK = 7;

// Körperliche Attribute bauen früher ab als Kopf-Attribute.
const PHYSICAL = ['scoring', 'doubles', 'consistency', 'stamina'];
const CLEVER = ['mental', 'checkout'];

export const TRAINING = {
  base: 0.12,            // Fähigkeitspunkte je Einheit bei Faktor 1 überall
  repeatDecay: 0.85,     // jede weitere Einheit derselben Art in einer Woche zählt weniger
  fatiguePerUnit: 9,
  fatiguePerStaminaUnit: 12,
  restRecovery: 16,      // je Ruhe-Einheit
  weeklyRecovery: 12,    // Grundregeneration, dazu bis +6 durch Ausdauer
  headroom: 15,          // ab so vielen Punkten unter dem Potenzial bremst Wachstum nicht mehr
  injuryFatigue: 70,     // ab hier steigt das Verletzungsrisiko
  injuryMaxChance: 0.12, // pro Woche bei Erschöpfung 100
  // Alterung (siehe makeAging): Abbau je Jahr = Tempo · (decayBase + decayGrowth · Jahre seit Beginn)
  decayBase: 0.45,       // Punkte pro Jahr direkt nach Beginn des Abbaus
  decayGrowth: 0.10,     // zusätzlich je Jahr seit Beginn: der Abbau beschleunigt sich langsam
  cleverShift: 6,        // Mental/Checkout bauen erst so viele Jahre später ab …
  cleverRate: 0.7,       // … und langsamer
};

/** Standard-Alterungsprofil (alte Spielstände ohne Profil): Abbau ab 38, normales Tempo. */
export const DEFAULT_AGING = { onset: 38, rate: 1 };
export const agingOf = (player) => player.aging ?? DEFAULT_AGING;

/**
 * Persönliches Alterungsprofil: `onset` = Alter, ab dem körperliche Attribute nachlassen, `rate` = Abbautempo.
 * Beides ist individuell (Streuung dominiert); höheres Talent verschiebt den Beginn leicht nach hinten
 * (+0,05 Jahre je Talentpunkt über 50: Talent 95 ≈ +2 Jahre). Das ist eine Annahme des Spiels, kein Messwert.
 * Seltene Extreme (spät + langsam) ergeben Dauerbrenner, die jenseits der 50 noch Weltklasse spielen.
 */
export function makeAging(rng, talent = 50) {
  const onset = clamp(38 + (talent - 50) * 0.05 + rng.gauss() * 3.5, 31, 54);
  const rate = clamp(Math.exp(rng.gauss() * 0.3), 0.5, 1.8);
  return { onset: Math.round(onset * 10) / 10, rate: Math.round(rate * 100) / 100 };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerpTable = (x, table) => {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (x <= table[i][0]) {
      const [x0, y0] = table[i - 1];
      const [x1, y1] = table[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return table.at(-1)[1];
};

/** Alterskurve für das Lerntempo: jung = schnell, ab Ende zwanzig langsam, danach kaum noch. */
export function ageFactor(age) {
  return lerpTable(age, [[16, 1.35], [18, 1.3], [22, 1.0], [28, 0.6], [33, 0.3], [38, 0.1], [60, 0.05]]);
}

/** Talent 0–100 → Lernfaktor 0,5–1,5. */
export const talentFactor = (talent) => 0.5 + clamp(talent, 0, 100) / 100;

/** Erschöpfung bremst den Trainingsertrag: bis 30 volle Wirkung, bei 100 nur noch 44 %. */
export const fatigueFactor = (fatigue) => 1 - 0.8 * clamp((fatigue - 30) / 70, 0, 1);

/** Je höher der Wert, desto zäher der Fortschritt. */
export const levelFactor = (rating) => 1 - clamp(rating, 0, 100) / 150;

/** Potenzial begrenzt: weich bremsend auf den letzten 15 Punkten, null am Potenzial. */
export const headroomFactor = (rating, potential) => clamp((potential - rating) / TRAINING.headroom, 0, 1);

/** Erfahrung (0–100) beschleunigt Mental und Checkout-Wissen bis zum Doppelten. */
export const experienceFactor = (attr, experience) => (CLEVER.includes(attr) ? 1 + clamp(experience, 0, 100) / 100 : 1);

/** Erklärbarer Ertrag einer ersten Einheit für ein Attribut (Basis für die Oberfläche). */
export function trainingBreakdown(player, attr) {
  const f = {
    base: TRAINING.base,
    talent: talentFactor(player.talent),
    age: ageFactor(player.age),
    level: levelFactor(player.ratings[attr]),
    headroom: headroomFactor(player.ratings[attr], player.potential),
    fatigue: fatigueFactor(player.fatigue),
    experience: experienceFactor(attr, player.experience),
  };
  return { ...f, gain: Object.values(f).reduce((a, b) => a * b, 1) };
}

/** Frische für das Matchmodell (0–100). */
export const energyOf = (player) => clamp(100 - player.fatigue, 0, 100);

/** Mittlere Stärke (nur Wurf-Attribute) – Maß für Vergleiche und Erfahrung. */
export function overall(ratings) {
  return (ratings.scoring * 2 + ratings.doubles * 1.5 + ratings.consistency + ratings.mental * 0.5) / 5;
}

/** Spieler im Format der Matchengine. */
export function toMatchPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    ratings: { ...player.ratings },
    style: player.style,
    energy: energyOf(player),
  };
}

// Fünf Einheiten + zwei Ruhetage ≈ neutrale Erschöpfungsbilanz (5·9 − 2·16 − 8 − Ausdauerbonus ≈ 0)
export const DEFAULT_PLAN = ['scoring', 'doubles', 'checkout', 'consistency', 'mental', 'rest', 'rest'];
export const defaultPlan = () => [...DEFAULT_PLAN];

export function validatePlan(plan) {
  if (!Array.isArray(plan) || plan.length !== SLOTS_PER_WEEK) throw new Error(`Ein Trainingsplan hat genau ${SLOTS_PER_WEEK} Einheiten`);
  for (const a of plan) if (!ACTIVITIES.includes(a)) throw new Error(`Unbekannte Trainingsart: ${a}`);
  return plan;
}

/**
 * Neuer Spieler. `ratings` ist optional; ohne Angabe ergeben sich die Werte aus
 * `level` (0–100, mittlere Stärke) und dem Seed (kleine Abweichungen je Attribut).
 */
export function createPlayer({ id = 'me', name = 'Du', age = 18, talent = 50, potential, level = 35, ratings, style, seed = 1, experience = 0, aging } = {}) {
  const rng = createRng(seed);
  const pot = clamp(potential ?? Math.round(45 + talent * 0.5), 1, 100);
  const base = ratings ?? Object.fromEntries(ATTRS.map((a) => [a, clamp(level + rng.gauss() * 4, 5, Math.min(pot, 100))]));
  return {
    id, name, age, talent, potential: pot,
    ratings: { ...base },
    experience,
    aging: aging ?? makeAging(rng, talent), // nach den Werten gezogen: bestehende Zufallsfolgen bleiben gleich
    fatigue: 0,
    injuredWeeks: 0,
    style: style ?? { scoringTarget: 20, favDouble: 16, aggression: 0.7 },
  };
}

function decayParams(attr, aging) {
  if (CLEVER.includes(attr)) return { from: aging.onset + TRAINING.cleverShift, k: aging.rate * TRAINING.cleverRate };
  if (PHYSICAL.includes(attr)) return { from: aging.onset, k: aging.rate };
  return null;
}

/** Abbau pro Woche für ein Attribut bei Alter `age`; 0 vor dem Beginn des Abbaus. */
export function decayPerWeek(attr, age, aging = DEFAULT_AGING) {
  const d = decayParams(attr, aging);
  if (!d || age <= d.from) return 0;
  return (d.k * (TRAINING.decayBase + TRAINING.decayGrowth * (age - d.from))) / 52;
}

/** Gesamter Abbau eines Attributs bis zum Alter `age` (Integral von decayPerWeek, Punkte). */
export function cumulativeDecay(attr, age, aging = DEFAULT_AGING) {
  const d = decayParams(attr, aging);
  if (!d || age <= d.from) return 0;
  const y = age - d.from;
  return d.k * (TRAINING.decayBase * y + (TRAINING.decayGrowth * y * y) / 2);
}

/** Verletzungswahrscheinlichkeit der Woche aus der Erschöpfung am Ende der Woche. */
export function injuryChance(fatigue, age = 25) {
  const over = clamp((fatigue - TRAINING.injuryFatigue) / (100 - TRAINING.injuryFatigue), 0, 1);
  const older = clamp((age - 30) / 20, 0, 1) * 0.02;
  return over === 0 ? 0 : over * TRAINING.injuryMaxChance + older;
}

/**
 * Eine Trainingswoche. Reine Funktion: Eingabespieler bleibt unverändert.
 * Verletzt (`injuredWeeks > 0`) wird jede Einheit zur Ruhe.
 * Der RNG wird pro Woche immer genau einmal für die Verletzung befragt (+ einmal für die Dauer, falls verletzt).
 * Rückgabe: { player, report }.
 */
export function advanceWeek(player, plan, rng) {
  validatePlan(plan);
  const next = { ...player, ratings: { ...player.ratings } };
  const injured = player.injuredWeeks > 0;
  const gains = Object.fromEntries(ATTRS.map((a) => [a, 0]));
  const counts = {};
  let fatigue = player.fatigue;
  let units = 0;

  for (const act of plan) {
    const eff = injured ? 'rest' : act;
    if (eff === 'rest') {
      fatigue -= TRAINING.restRecovery;
      continue;
    }
    units++;
    const n = (counts[eff] = (counts[eff] ?? 0) + 1);
    const b = trainingBreakdown({ ...next, fatigue: clamp(fatigue, 0, 100) }, eff);
    const gain = b.gain * Math.pow(TRAINING.repeatDecay, n - 1);
    next.ratings[eff] = Math.min(next.potential, next.ratings[eff] + gain);
    gains[eff] += gain;
    fatigue += eff === 'stamina' ? TRAINING.fatiguePerStaminaUnit : TRAINING.fatiguePerUnit;
  }

  fatigue -= TRAINING.weeklyRecovery + (6 * next.ratings.stamina) / 100;
  fatigue = clamp(fatigue, 0, 100);

  // Alterung (nach dem Training): trainieren kann den Abbau nur ausgleichen
  const decay = Object.fromEntries(ATTRS.map((a) => [a, 0]));
  for (const a of ATTRS) {
    const d = decayPerWeek(a, player.age, agingOf(player));
    if (d > 0) { next.ratings[a] = Math.max(1, next.ratings[a] - d); decay[a] = d; }
  }

  // Verletzung
  let injuredWeeks = Math.max(0, player.injuredWeeks - 1);
  let newInjury = false;
  const roll = rng.next();
  if (!injured && roll < injuryChance(fatigue, player.age)) {
    injuredWeeks = 1 + rng.int(6);
    newInjury = true;
  }

  next.fatigue = fatigue;
  next.injuredWeeks = injuredWeeks;
  next.age = player.age + 1 / 52;
  return {
    player: next,
    report: { gains, decay, fatigueBefore: player.fatigue, fatigueAfter: fatigue, units, forcedRest: injured, newInjury, injuredWeeks },
  };
}

/** Rechnet mehrere Wochen mit demselben Plan (Seed → exakt reproduzierbar). */
export function simulateWeeks(player, plan, weeks, seed = 1) {
  const rng = createRng(seed);
  let p = player;
  const reports = [];
  for (let i = 0; i < weeks; i++) {
    const r = advanceWeek(p, plan, rng);
    p = r.player;
    reports.push(r.report);
  }
  return { player: p, reports, rngState: rng.state() };
}

/** Ermüdung durch ein Match: wächst mit der Zahl der gespielten Legs. */
export function applyMatchFatigue(player, legsPlayed) {
  return { ...player, fatigue: clamp(player.fatigue + 2 + 0.9 * legsPlayed, 0, 100) };
}

/**
 * Erfahrung aus einem Match: gegen stärkere Gegner deutlich mehr, ein Sieg gibt ein Fünftel extra.
 * Stärke = overall(). Ergebnis ist der Spieler mit neuer Erfahrung (0–100).
 */
export function applyMatchExperience(player, opponentRatings, won) {
  const diff = overall(opponentRatings) - overall(player.ratings);
  const delta = clamp(1 + diff / 20, 0.2, 2.5) * (won ? 1.2 : 1);
  return { ...player, experience: clamp(player.experience + delta, 0, 100) };
}

// --- Spielstand der Entwicklungsphase ----------------------------------------
// Eine Trainingswoche zieht ihren Zufall aus (Seed, Woche): kein gespeicherter RNG-Zustand
// nötig, und ein Neuladen mitten in der Woche ändert nichts am Ergebnis.
export const weekRng = (seed, week) => createRng((Math.imul(seed >>> 0, 2654435761) + Math.imul(week + 1, 40503)) >>> 0);

export const CAREER_VERSION = 1;

export const PRODIGY_CHANCE = 0.03; // Anteil Wunderkinder bei zufälliger Talentwahl

/**
 * Neue Entwicklungs-Karriere. `archetype`:
 *  - 'random' (Standard): meist normales Talent, mit PRODIGY_CHANCE ein Wunderkind
 *  - 'normal': Talent 40–90, Start mit 18 Jahren
 *  - 'prodigy': Talent 95–100, Potenzial 97–99, startet mit 17 schon an der Weltspitze (Ø ~80–90)
 * Das Startniveau hängt vom Talent ab: wer talentiert ist, hat vorher schon viel gespielt.
 */
export function createCareer({ name = 'Du', seed = 1, age, level, archetype = 'random' } = {}) {
  const rng = createRng(seed);
  const roll = rng.next();
  const kind = archetype === 'random' ? (roll < PRODIGY_CHANCE ? 'prodigy' : 'normal') : archetype;
  let talent;
  let potential;
  let start;
  if (kind === 'prodigy') {
    talent = Math.round(95 + rng.next() * 5);
    potential = Math.round(97 + rng.next() * 2);
    start = 80 + rng.next() * 10;
    age ??= 17;
  } else {
    talent = Math.round(40 + rng.next() * 50);
    potential = Math.round(clamp(45 + talent * 0.5 + rng.gauss() * 4, 50, 98));
    start = 34 + (talent - 40) * 0.3 + rng.gauss() * 2;
    age ??= 18;
  }
  return {
    v: CAREER_VERSION, seed, week: 0, archetype: kind,
    player: createPlayer({ name, age, talent, potential, level: level ?? start, seed: seed + 1 }),
    plan: defaultPlan(),
    log: [],
  };
}

/** Eine Woche weiter. Rückgabe: neuer Spielstand (Eingabe unverändert) und der Wochenbericht. */
export function playWeek(career, plan = career.plan) {
  const { player, report } = advanceWeek(career.player, plan, weekRng(career.seed, career.week));
  const entry = { week: career.week + 1, report };
  return { career: { ...career, player, plan: [...plan], week: career.week + 1, log: [...career.log, entry].slice(-104) }, report };
}

/** Matchfolgen für den Entwicklungsspieler: Erschöpfung nach gespielten Legs, Erfahrung nach Gegner und Ergebnis. */
export function applyMatchResult(career, { legsPlayed, opponentRatings, won }) {
  let p = applyMatchFatigue(career.player, legsPlayed);
  p = applyMatchExperience(p, opponentRatings, won);
  return { ...career, player: p };
}
