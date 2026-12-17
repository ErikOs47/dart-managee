// Schnelles, ergebnisbasiertes Matchmodell für KI gegen KI (Phase 3).
// Statt jeden Dart zu werfen, wird jedes Leg aus den Fähigkeiten gewürfelt:
//   logit(P Leg-Sieg A) = Σ COEF[attr]·(A − B) + (Tagesform-Differenz)·(COEF.scoring + COEF.doubles) ± START·Niveau
// COEF und START stammen aus einer Regression gegen die volle Wurfsimulation (scripts/fit-quicksim.js,
// R² ≈ 0,92); tests/quicksim.test.js sichert die Abweichung zur vollen Simulation ab.
// Der Matchablauf (Anwurfwechsel je Leg, Satz-Anwurf, Legs/Sätze) entspricht core/match.js.
import { createRng } from './rng.js';
import { isDecidingSet, setWon } from './format.js';
import { PRESSURE_MAX_MALUS } from './throw.js';
import { energyOf } from './player.js';

// Logit-Punkte pro Fähigkeitspunkt Differenz. Konstanz zeigte im Fit keinen messbaren Einfluss auf das
// Leg-Ergebnis (wirkt über die Tagesform) und Checkout-Wissen wurde nicht mitkalibriert (beides: 0).
// Die Fit-Werte (scoring 0,0416, doubles 0,023, mental 0,0037, stamina 0,0012) sind mit ×1,2 korrigiert:
// Rauschen in den Messdaten verwässert die Regression, der Matchvergleich (tests/quicksim.test.js) zeigte
// sonst durchgängig zu geringe Vorteile für den Stärkeren (70 gegen 60: 83 % statt 87 %).
const FIT = { scoring: 0.0416, doubles: 0.023, mental: 0.0037, stamina: 0.0012 };
const DILUTION = 1.2;
export const COEF = {
  scoring: FIT.scoring * DILUTION, doubles: FIT.doubles * DILUTION, consistency: 0,
  mental: FIT.mental * DILUTION, stamina: FIT.stamina * DILUTION, checkout: 0,
};
// Anwurfvorteil in Logit-Punkten je Punkt mittleren Niveaus (wächst mit der Finish-Stärke).
export const START = 0.0045;
const LEVEL_KEYS = ['scoring', 'doubles', 'consistency', 'mental', 'stamina'];

// Persönliche Abweichungen vom Durchschnitt (nicht mitkalibriert in COEF, dort ist der Normalfall enthalten):
// Druckverhalten (Faktor auf den Druckabzug), Matchverschleiß (Faktor auf die Müdigkeit langer Matches) und
// Frische vor dem Match. Wirkung als Fähigkeitspunkte je Leg; nur die Abweichung von 1 zählt.
// PRESS_BASE: mittlerer Druck in einem Leg (Finish in Reichweite), PRESS_SCALE: Anteil der Spielstandslage, per Messung gegen die volle Simulation gesetzt.
export const PRESS_BASE = 0.1;
export const PRESS_SCALE = 0.5;
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const level = (a, b) => LEVEL_KEYS.reduce((t, k) => t + a.ratings[k] + b.ratings[k], 0) / (2 * LEVEL_KEYS.length);

/** Logit-Differenz der Stärke (ohne Anwurf, ohne Tagesform). */
export function strengthDiff(a, b) {
  let d = 0;
  for (const k of Object.keys(COEF)) d += COEF[k] * ((a.ratings[k] ?? 0) - (b.ratings[k] ?? 0));
  return d;
}

/** Wahrscheinlichkeit, dass A ein Leg gewinnt. `form` = Tagesformdifferenz A − B in Fähigkeitspunkten. */
export function legWinProb(a, b, aStarts, form = 0) {
  const adv = START * level(a, b);
  return sigmoid(strengthDiff(a, b) + form * (COEF.scoring + COEF.doubles) + (aStarts ? adv : -adv));
}

/**
 * Spielt ein Match ergebnisbasiert. players = [A, B] mit ratings; format wie im Match.
 * Rückgabe: { winner (0|1), sets: [a, b], legs: [a, b] (Legs im letzten Satz), legsTotal: [a, b], legsPlayed }.
 */
export function quickMatch(players, format, rng, { firstThrower = 0 } = {}) {
  const [a, b] = players;
  const tired = [a, b].map((p) => (p.fatigue !== undefined ? (100 - energyOf(p)) * 0.12 : 0));
  const formOf = (p) => rng.gauss() * (2 + 8 * (1 - p.ratings.consistency / 100));
  const form = formOf(a) - formOf(b) + (a.formTrend ?? 0) - (b.formTrend ?? 0);
  const sets = [0, 0];
  const total = [0, 0];
  let legs = [0, 0];
  let setIndex = 0;
  for (;;) {
    const starter = (firstThrower + setIndex + legs[0] + legs[1]) % 2;
    const adj = personal(players, tired, format, sets, legs, total[0] + total[1]);
    const winner = rng.next() < legWinProb(a, b, starter === 0, form + adj) ? 0 : 1;
    legs[winner]++;
    total[winner]++;
    if (setWon(legs[winner], legs[1 - winner], format, isDecidingSet(sets, format))) {
      sets[winner]++;
      if (sets[winner] === format.setsToWin) {
        return { winner, sets, legs, legsTotal: total, legsPlayed: total[0] + total[1] };
      }
      setIndex++;
      legs = [0, 0];
    }
  }
}

/** Persönliche Abweichungen für das nächste Leg: Differenz A − B in Fähigkeitspunkten. */
function personal(players, tired, format, sets, legs, legsPlayed) {
  const deciding = isDecidingSet(sets, format);
  const dev = players.map((p, i) => {
    const o = 1 - i;
    const winsSet = setWon(legs[i] + 1, legs[o], format, deciding);
    const winsMatch = winsSet && sets[i] + 1 === format.setsToWin;
    const oppSet = setWon(legs[o] + 1, legs[i], format, deciding);
    const oppMatch = oppSet && sets[o] + 1 === format.setsToWin;
    let structural = winsMatch ? 0.3 : winsSet ? 0.15 : 0;
    structural += oppMatch ? 0.2 : oppSet ? 0.08 : 0;
    if (winsMatch && oppMatch) structural += 0.1;
    const pressure = Math.min(1, PRESS_BASE + PRESS_SCALE * structural);
    const press = pressure * PRESSURE_MAX_MALUS * (1 - 0.85 * p.ratings.mental / 100);
    const long = Math.min(12, (1 - p.ratings.stamina / 100) * 0.6 * legsPlayed);
    return -((p.pressureFactor ?? 1) - 1) * press - ((p.wear ?? 1) - 1) * long - tired[i];
  });
  return dev[0] - dev[1];
}

/** Gewinnwahrscheinlichkeit eines Matches (Monte-Carlo mit festem Seed, deterministisch). */
export function matchWinProb(players, format, { n = 2000, seed = 1 } = {}) {
  const rng = createRng(seed);
  let w = 0;
  for (let i = 0; i < n; i++) if (quickMatch(players, format, rng, { firstThrower: i % 2 }).winner === 0) w++;
  return w / n;
}
