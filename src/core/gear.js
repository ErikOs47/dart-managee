// Ausrüstung (Phase 5): Barrel (Gewicht), Flight (Form), Shaft (Länge), jeweils in drei Qualitätsstufen.
// Jeder Spieler hat verborgene Vorlieben (idealer Barrelwert, Lieblingsflight, Lieblingsshaft). Wer passende
// Teile spielt, bekommt kleine Zuschläge auf Scoring, Doppel und Konstanz (zusammen höchstens etwa +3 bis +4
// Punkte, so viel wie etwa ein Trainingsjahr); unpassende Teile kosten bis zu −1,5. Das „Gefühl“ der aktuellen
// Teile ist sichtbar, die Vorlieben nicht: Ausprobieren kostet Geld. Qualität ist nur ein kleiner Bonus und
// ersetzt die Passung nicht. Reine Logik, Zuschläge wirken auf die Fähigkeiten im Match (applyGear).
import { createRng } from './rng.js';

export const BARREL_WEIGHTS = [18, 20, 22, 24, 26, 28];
export const FLIGHTS = ['standard', 'slim', 'kite', 'pear'];
export const SHAFTS = ['short', 'medium', 'long'];
export const TIER_NAMES = ['Einsteiger', 'Standard', 'Profi'];
export const FLIGHT_LABELS = { standard: 'Standard', slim: 'Slim', kite: 'Kite', pear: 'Pear' };
export const SHAFT_LABELS = { short: 'kurz', medium: 'mittel', long: 'lang' };
const PRICES = { barrel: [25, 70, 180], flight: [4, 9, 18], shaft: [8, 15, 30] };

export const DEFAULT_GEAR = Object.freeze({
  barrel: Object.freeze({ weight: 22, tier: 0 }),
  flight: Object.freeze({ shape: 'standard', tier: 0 }),
  shaft: Object.freeze({ length: 'medium', tier: 0 }),
});
export const gearOf = (career) => career.gear ?? DEFAULT_GEAR;
export const partPrice = (kind, tier) => PRICES[kind][tier];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Verborgene Vorlieben, deterministisch aus dem Karriere-Seed (ändern sich nie). */
export function gearPrefs(seed) {
  const rng = createRng(((seed ?? 1) ^ 0x6ea7c1) >>> 0);
  const idealWeight = Math.round(clamp(22 + rng.gauss() * 2.5, 18, 28));
  const flights = [...FLIGHTS];
  const bestFlight = flights.splice(rng.int(flights.length), 1)[0];
  const secondFlight = flights[rng.int(flights.length)];
  const shaft = SHAFTS[rng.int(SHAFTS.length)];
  return { idealWeight, bestFlight, secondFlight, shaft };
}

/** Passung der drei Teile 0 (schlecht) … 1 (ideal). */
export function gearFit(gear, prefs) {
  const d = Math.abs(gear.barrel.weight - prefs.idealWeight);
  return {
    barrel: clamp(1 - d / 5, 0, 1),
    flight: gear.flight.shape === prefs.bestFlight ? 1 : gear.flight.shape === prefs.secondFlight ? 0.5 : 0,
    shaft: gear.shaft.length === prefs.shaft ? 1 : 0,
  };
}

/** Fähigkeitszuschläge der Ausrüstung: { scoring, doubles, consistency }. */
export function gearOffsets(gear, prefs) {
  const f = gearFit(gear, prefs);
  const barrel = f.barrel * 3 - 1.5; // −1,5 … +1,5 Punkte-Skala, verteilt auf Scoring/Doppel
  const flight = f.flight === 1 ? 1 : f.flight === 0.5 ? 0.3 : -0.5;
  const shaft = f.shaft === 1 ? 0.8 : -0.4;
  const q = gear.barrel.tier * 0.5 + gear.flight.tier * 0.3 + gear.shaft.tier * 0.2;
  return {
    scoring: barrel * 1.0 + gear.barrel.tier * 0.5,
    doubles: barrel * 0.5 + flight * 0.5 + shaft + q * 0.8,
    consistency: flight + gear.flight.tier * 0.3,
  };
}

/** Spieler mit Ausrüstungszuschlägen auf den Fähigkeiten (für Match und Welt; die Karriere speichert die Rohwerte). */
export function applyGear(player, gear, seed) {
  const o = gearOffsets(gear ?? DEFAULT_GEAR, gearPrefs(seed));
  const r = player.ratings;
  return { ...player, ratings: { ...r, scoring: clamp(r.scoring + o.scoring, 1, 100), doubles: clamp(r.doubles + o.doubles, 1, 100), consistency: clamp(r.consistency + o.consistency, 1, 100) } };
}

const word = (x) => (x >= 0.85 ? 'sehr gut' : x >= 0.55 ? 'gut' : x >= 0.25 ? 'mäßig' : 'ungewohnt');
/** Gefühl der aktuellen Teile in Worten (die Vorlieben selbst bleiben verborgen). */
export function gearFeel(gear, prefs) {
  const f = gearFit(gear, prefs);
  return { barrel: word(f.barrel), flight: word(f.flight), shaft: word(f.shaft) };
}

export const describePart = (kind, part) => (kind === 'barrel' ? `${part.weight} g` : kind === 'flight' ? FLIGHT_LABELS[part.shape] : SHAFT_LABELS[part.length]) + ` · ${TIER_NAMES[part.tier]}`;
