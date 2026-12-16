// Spielerentwicklung (Phase 2): Attribute, Talent/Potenzial, Alterung, Erfahrung,
// Wochentraining und Erschöpfung. Reine Logik, deterministisch aus Zustand + Plan + RNG.
//
// Der Spielerzustand ist reines JSON (speicherbar):
//  { id, name, age (Jahre, Dezimal), talent (0–100), potential (Obergrenze je Attribut),
//    ratings: { scoring, doubles, checkout, consistency, mental, stamina },
//    experience (0–100), fatigue (0–100), injuredWeeks, style }
// Die Matchengine bekommt über toMatchPlayer() Werte und „Frische“ (energy = 100 − fatigue).
import { createRng } from './rng.js';
import { createFinance } from './economy.js';
import { DEFAULT_GEAR } from './gear.js';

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
  onsetMean: 40,         // mittlerer Beginn des Abbaus (Alter), Streuung onsetSd
  onsetSd: 4,
  decayBase: 0.30,       // Punkte pro Jahr direkt nach Beginn des Abbaus
  decayGrowth: 0.03,     // zusätzlich je Jahr seit Beginn: der Abbau beschleunigt sich langsam
  cleverShift: 6,        // Mental/Checkout bauen erst so viele Jahre später ab …
  cleverRate: 0.7,       // … und langsamer
  // Streuung der Entwicklung (Mittelwert jeweils neutral)
  noise: 0.25,           // Standardabweichung (lognormal) des Ertrags je Einheit; × persönliche volatility
  breakthroughChance: 0.005, // je trainiertem Attribut und Woche: Durchbruch
  breakthroughBase: 1,   // Punkte, dazu bis +breakthroughSpan, jeweils × Luft zur Obergrenze
  breakthroughSpan: 1.5,
  longInjuryChance: 0.08, // Anteil schwerer Verletzungen (8–30 Wochen statt 1–6)
  formKeep: 0.92,        // Formkurve: Anteil der Vorwoche (AR(1)) …
  formStep: 0.8,         // … plus Zufallsschritt (× 1,25 − 0,5·Mental/100): Stationäre Streuung ≈ 2 Fähigkeitspunkte
  formMax: 8,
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
  const onset = clamp(TRAINING.onsetMean + (talent - 50) * 0.05 + rng.gauss() * TRAINING.onsetSd, 31, 54);
  const rate = clamp(Math.exp(rng.gauss() * 0.3), 0.5, 1.8);
  return { onset: Math.round(onset * 10) / 10, rate: Math.round(rate * 100) / 100 };
}

/**
 * Persönliche Eigenschaften der Entwicklung (alle individuell gezogen, Mittel neutral):
 *  - maturity (−4 … +5): staucht oder streckt die Lernkurve in der Zeit (siehe learningAge); negativ = Frühentwickler
 *    (lernt schneller, ist früher fertig), positiv = Spätzünder (lernt langsamer, dafür länger)
 *  - aptitude je Attribut (0,6–1,6): Veranlagung, wie schnell das Attribut lernt (Scoring-/Doppel-/Kopftyp)
 *  - caps je Attribut (−8 … +8): Obergrenze = Potenzial + Offset; Stärken und Schwächen im Endniveau
 *  - recovery (0,8–1,25): Erholungstempo (Ruhe und Grundregeneration)
 *  - fragility (0,5–2): Verletzungsanfälligkeit
 *  - volatility (0,6–1,6): wie sprunghaft der Fortschritt von Woche zu Woche ist
 *  - pressure (0,7–1,4): Druckverhalten im Match (Faktor auf den Druckabzug; < 1 = Big-Match-Spieler, > 1 nervös)
 *  - wear (0,8–1,3): Matchverschleiß (Faktor auf die Müdigkeit durch lange Matches und auf die Erschöpfung danach)
 *  - learner (0,7–1,4): wie viel Erfahrung ein Spieler aus Matches zieht
 * Spielstände ohne Eigenschaften nutzen NEUTRAL_TRAITS (alles 1 bzw. 0).
 */
export const NEUTRAL_TRAITS = Object.freeze({
  maturity: 0,
  aptitude: Object.freeze({ scoring: 1, doubles: 1, checkout: 1, consistency: 1, mental: 1, stamina: 1 }),
  caps: Object.freeze({ scoring: 0, doubles: 0, checkout: 0, consistency: 0, mental: 0, stamina: 0 }),
  recovery: 1, fragility: 1, volatility: 1, pressure: 1, wear: 1, learner: 1,
});
// Ältere Spielstände kennen neuere Eigenschaften nicht: fehlende Werte werden neutral ergänzt
export const traitsOf = (player) => {
  const t = player.traits;
  if (!t) return NEUTRAL_TRAITS;
  return t.learner === undefined || t.pressure === undefined || t.wear === undefined ? { ...NEUTRAL_TRAITS, ...t } : t;
};
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d + 0; // „+ 0“ macht aus −0 eine 0 (JSON-fest)

export function makeTraits(rng) {
  const aptitude = {};
  const caps = {};
  for (const a of ATTRS) {
    aptitude[a] = round(clamp(Math.exp(rng.gauss() * 0.2 - 0.02), 0.6, 1.6), 2);
    caps[a] = round(clamp(rng.gauss() * 4, -8, 8), 1);
  }
  return {
    maturity: round(clamp(rng.gauss() * 2, -4, 5), 1),
    aptitude,
    caps,
    recovery: round(clamp(Math.exp(rng.gauss() * 0.12), 0.8, 1.25), 2),
    fragility: round(clamp(Math.exp(rng.gauss() * 0.35), 0.5, 2), 2),
    volatility: round(clamp(Math.exp(rng.gauss() * 0.25), 0.6, 1.6), 2),
    pressure: round(clamp(Math.exp(rng.gauss() * 0.2), 0.7, 1.4), 2),
    wear: round(clamp(Math.exp(rng.gauss() * 0.15), 0.8, 1.3), 2),
    learner: round(clamp(Math.exp(rng.gauss() * 0.2), 0.7, 1.4), 2),
  };
}

/** Obergrenze eines Attributs: Potenzial plus persönlicher Offset (höchstens 100). */
export const capOf = (player, attr) => clamp(player.potential + traitsOf(player).caps[attr], 20, 100);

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

/**
 * Zeitstauchung der Lernkurve durch die Reife: Tempo s = 1 − 0,07·maturity (Frühentwickler s > 1, Spätzünder s < 1).
 * Wirksames Alter = 16 + (Alter − 16)·s, Lerntempo ×s. Die Fläche unter der Kurve bleibt gleich: wer früh lernt,
 * erreicht sein Potenzial früher, wer spät lernt, später – nicht ein anderes Niveau.
 */
export function learningAge(age, maturity = 0) {
  const speed = 1 - 0.07 * maturity;
  return { eff: 16 + (age - 16) * speed, speed };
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
    age: (() => { const l = learningAge(player.age, traitsOf(player).maturity); return ageFactor(l.eff) * l.speed; })(),
    aptitude: traitsOf(player).aptitude[attr],
    level: levelFactor(player.ratings[attr]),
    headroom: headroomFactor(player.ratings[attr], capOf(player, attr)),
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
    formTrend: player.formTrend ?? 0, // Formkurve: gute/schlechte Phase wirkt als Fähigkeitspunkte im Match
    pressureFactor: traitsOf(player).pressure, // Druckverhalten (Faktor auf den Druckabzug)
    wear: traitsOf(player).wear,                // Matchverschleiß (Faktor auf die Müdigkeit im Match)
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
export function createPlayer({ id = 'me', name = 'Du', age = 18, talent = 50, potential, level = 35, ratings, style, seed = 1, experience = 0, aging, traits } = {}) {
  const rng = createRng(seed);
  const pot = clamp(potential ?? Math.round(45 + talent * 0.5), 1, 100);
  const tr = traits ?? makeTraits(createRng((Math.imul(seed >>> 0, 2246822519) + 374761393) >>> 0)); // eigener Strom: Startwerte bleiben unberührt
  const cap = (a) => clamp(pot + tr.caps[a], 20, 100);
  const base = ratings ?? Object.fromEntries(ATTRS.map((a) => [a, clamp(level + rng.gauss() * 4, 5, cap(a))]));
  return {
    id, name, age, talent, potential: pot,
    ratings: { ...base },
    experience,
    aging: aging ?? makeAging(rng, talent), // nach den Werten gezogen: bestehende Zufallsfolgen bleiben gleich
    traits: tr,
    formTrend: 0,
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
export function injuryChance(fatigue, age = 25, fragility = 1) {
  const over = clamp((fatigue - TRAINING.injuryFatigue) / (100 - TRAINING.injuryFatigue), 0, 1);
  const older = clamp((age - 30) / 20, 0, 1) * 0.02;
  return over === 0 ? 0 : clamp((over * TRAINING.injuryMaxChance + older) * fragility, 0, 0.5);
}

/**
 * Eine Trainingswoche. Reine Funktion: Eingabespieler bleibt unverändert.
 * Verletzt (`injuredWeeks > 0`) wird jede Einheit zur Ruhe.
 * Zufall (feste Reihenfolge, nur von Plan und Zustand abhängig): je Einheit ein Ertragsfaktor, je trainiertem Attribut
 * eine Durchbruch-Probe, dann Verletzung (+ Dauer, falls verletzt) und der Schritt der Formkurve.
 * `noise: false` rechnet den Erwartungswert ohne Ertragsstreuung und Durchbrüche (für Vorschauen).
 * Rückgabe: { player, report }.
 */
// boost: Trainereffekt auf den Ertrag je Einheit, recoveryMul/fragilityMul: Physio (Erholung, Verletzungsanfälligkeit); Standard 1
export function advanceWeek(player, plan, rng, { noise = true, boost = 1, recoveryMul = 1, fragilityMul = 1 } = {}) {
  validatePlan(plan);
  const tr = traitsOf(player);
  const next = { ...player, ratings: { ...player.ratings } };
  const injured = player.injuredWeeks > 0;
  const gains = Object.fromEntries(ATTRS.map((a) => [a, 0]));
  const counts = {};
  const sigma = TRAINING.noise * tr.volatility;
  let fatigue = player.fatigue;
  let units = 0;

  for (const act of plan) {
    const eff = injured ? 'rest' : act;
    if (eff === 'rest') {
      fatigue -= TRAINING.restRecovery * tr.recovery * recoveryMul;
      continue;
    }
    units++;
    const n = (counts[eff] = (counts[eff] ?? 0) + 1);
    const b = trainingBreakdown({ ...next, fatigue: clamp(fatigue, 0, 100) }, eff);
    const luck = noise ? Math.exp(sigma * rng.gauss() - (sigma * sigma) / 2) : 1;
    const before = next.ratings[eff];
    next.ratings[eff] = Math.min(capOf(next, eff), before + b.gain * boost * Math.pow(TRAINING.repeatDecay, n - 1) * luck);
    gains[eff] += next.ratings[eff] - before;
    fatigue += eff === 'stamina' ? TRAINING.fatiguePerStaminaUnit : TRAINING.fatiguePerUnit;
  }

  // Durchbrüche: seltene Sprünge in einem trainierten Attribut (kleiner, wenn es nah an der Obergrenze liegt)
  const breakthroughs = [];
  if (noise) {
    for (const a of ATTRS) {
      if (!counts[a] || rng.next() >= TRAINING.breakthroughChance) continue;
      const bonus = (TRAINING.breakthroughBase + rng.next() * TRAINING.breakthroughSpan) * headroomFactor(next.ratings[a], capOf(next, a));
      const before = next.ratings[a];
      next.ratings[a] = Math.min(capOf(next, a), before + bonus);
      gains[a] += next.ratings[a] - before;
      if (next.ratings[a] > before) breakthroughs.push(a);
    }
  }

  fatigue -= (TRAINING.weeklyRecovery + (6 * next.ratings.stamina) / 100) * tr.recovery * recoveryMul;
  fatigue = clamp(fatigue, 0, 100);

  // Alterung (nach dem Training): trainieren kann den Abbau nur ausgleichen
  const decay = Object.fromEntries(ATTRS.map((a) => [a, 0]));
  for (const a of ATTRS) {
    const d = decayPerWeek(a, player.age, agingOf(player));
    if (d > 0) { next.ratings[a] = Math.max(1, next.ratings[a] - d); decay[a] = d; }
  }

  // Verletzung: meist 1–6 Wochen, selten ein schwerer Ausfall (8–30)
  let injuredWeeks = Math.max(0, player.injuredWeeks - 1);
  let newInjury = false;
  const roll = rng.next();
  if (!injured && roll < injuryChance(fatigue, player.age, tr.fragility * fragilityMul)) {
    injuredWeeks = rng.next() < TRAINING.longInjuryChance ? 8 + rng.int(23) : 1 + rng.int(6);
    newInjury = true;
  }

  // Formkurve: gute und schlechte Phasen über Wochen; Mental beruhigt sie
  const step = TRAINING.formStep * (1.25 - (0.5 * clamp(next.ratings.mental, 0, 100)) / 100);
  next.formTrend = clamp((player.formTrend ?? 0) * TRAINING.formKeep + step * rng.gauss(), -TRAINING.formMax, TRAINING.formMax);

  next.fatigue = fatigue;
  next.injuredWeeks = injuredWeeks;
  next.age = player.age + 1 / 52;
  return {
    player: next,
    report: { gains, decay, fatigueBefore: player.fatigue, fatigueAfter: fatigue, units, forcedRest: injured, newInjury, injuredWeeks, breakthroughs, formTrend: next.formTrend },
  };
}

/**
 * Empfohlener Plan für diesen Spieler: so viele der fünf Standard-Einheiten, wie seine Erholung trägt
 * (Erschöpfungsbilanz ≤ 0 im Erwartungswert, gemessen bei mittlerer Erschöpfung 30). Gute Erholer behalten 5, schlechte 4 oder 3.
 */
export function recommendedPlan(player) {
  const order = ['scoring', 'doubles', 'checkout', 'consistency', 'mental'];
  for (let units = 5; units >= 2; units--) {
    const plan = [...order.slice(0, units), ...Array(SLOTS_PER_WEEK - units).fill('rest')];
    const probe = { ...player, fatigue: 30, injuredWeeks: 0 };
    if (advanceWeek(probe, plan, createRng(1), { noise: false }).report.fatigueAfter <= 30.5) return plan;
  }
  return Array(SLOTS_PER_WEEK).fill('rest');
}

/** Plan, wie ihn ein KI-Spieler wählt: bei Erschöpfung weniger Einheiten, verletzt nur Ruhe. */
export function adaptivePlan(player) {
  if (player.fatigue >= 60) return ['scoring', 'doubles', 'rest', 'rest', 'rest', 'rest', 'rest'];
  if (player.fatigue >= 40) return ['scoring', 'doubles', 'consistency', 'checkout', 'rest', 'rest', 'rest'];
  return defaultPlan();
}

/** Rechnet mehrere Wochen mit demselben Plan oder einer Planfunktion (Seed → exakt reproduzierbar). */
export function simulateWeeks(player, plan, weeks, seed = 1) {
  const rng = createRng(seed);
  let p = player;
  const reports = [];
  for (let i = 0; i < weeks; i++) {
    const r = advanceWeek(p, typeof plan === 'function' ? plan(p) : plan, rng); // plan: Array oder (Spieler) → Array
    p = r.player;
    reports.push(r.report);
  }
  return { player: p, reports, rngState: rng.state() };
}

/** Ermüdung durch ein Match: wächst mit der Zahl der gespielten Legs. */
export function applyMatchFatigue(player, legsPlayed) {
  return { ...player, fatigue: clamp(player.fatigue + (2 + 0.9 * legsPlayed) * traitsOf(player).wear, 0, 100) };
}

/**
 * Erfahrung aus einem Match: gegen stärkere Gegner deutlich mehr, ein Sieg gibt ein Fünftel extra.
 * Stärke = overall(). Ergebnis ist der Spieler mit neuer Erfahrung (0–100).
 */
export function applyMatchExperience(player, opponentRatings, won) {
  const diff = overall(opponentRatings) - overall(player.ratings);
  const delta = clamp(1 + diff / 20, 0.2, 2.5) * (won ? 1.2 : 1) * traitsOf(player).learner;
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
  const player = createPlayer({ name, age, talent, potential, level: level ?? start, seed: seed + 1 });
  return {
    v: CAREER_VERSION, seed, week: 0, archetype: kind,
    player,
    plan: recommendedPlan(player), // passt zur persönlichen Erholung (Standardplan nur bei durchschnittlicher)
    fin: createFinance(),          // Kasse, Sponsoren, Ruf (Phase 5)
    gear: DEFAULT_GEAR,            // Ausrüstung (Phase 5)
    log: [],
  };
}

/** Eine Woche weiter. Rückgabe: neuer Spielstand (Eingabe unverändert) und der Wochenbericht. */
export function playWeek(career, plan = career.plan, opts = {}) {
  const { player, report } = advanceWeek(career.player, plan, weekRng(career.seed, career.week), opts);
  const entry = { week: career.week + 1, report };
  return { career: { ...career, player, plan: [...plan], week: career.week + 1, log: [...career.log, entry].slice(-104) }, report };
}

/** Matchfolgen für den Entwicklungsspieler: Erschöpfung nach gespielten Legs, Erfahrung nach Gegner und Ergebnis. */
export function applyMatchResult(career, { legsPlayed, opponentRatings, won }) {
  let p = applyMatchFatigue(career.player, legsPlayed);
  p = applyMatchExperience(p, opponentRatings, won);
  return { ...career, player: p };
}
