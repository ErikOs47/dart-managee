// Wurfmodell: Wohin fliegt der Dart, wenn der Spieler auf `aim` zielt?
//
// Treffpunkt = Zielpunkt + zweidimensionale Normalverteilung.
//  - Streuung σ hängt von der effektiven Fähigkeit ab (Scoring bzw. Doppel,
//    dazu Tagesform, Druck, Erschöpfung).
//  - Konstanz bestimmt, wie stark σ von Dart zu Dart schwankt (lognormaler Faktor
//    → gelegentlich ein Ausreißer-Wurf).
//  - vertikal streut ein Wurf etwas mehr als horizontal (Armbewegung).
// Das Feld ergibt sich ausschließlich aus der Geometrie (board.js), nicht aus Tabellen.
import { hitAt } from './board.js';
import { evaluateDart } from './rules.js';
import { createRng } from './rng.js';

// Kalibrierung (siehe scripts/calibrate.js und tests/calibration.test.js)
export const SIGMA_BEST = 6.2; // mm bei Fähigkeit 100
export const SIGMA_WORST = 44; // mm bei Fähigkeit 0
export const VERTICAL_FACTOR = 1.12;
export const PRESSURE_MAX_MALUS = 28; // Fähigkeitspunkte bei Druck 1 und mental 0

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Streuung (mm) zu einer Fähigkeit 0–100; exponentiell, damit Spitzenniveau nicht linear billig ist. */
export function sigmaFor(rating) {
  const r = clamp(rating, 0, 100);
  return SIGMA_BEST * Math.pow(SIGMA_WORST / SIGMA_BEST, (100 - r) / 100);
}

/** Abzug auf die Fähigkeit durch Druck (0–1); mentale Stärke dämpft ihn stark. */
export function pressureMalus(pressure, mental) {
  return clamp(pressure, 0, 1) * PRESSURE_MAX_MALUS * (1 - 0.85 * clamp(mental, 0, 100) / 100);
}

/**
 * Wurfmodell für einen Dart.
 * player.ratings: { scoring, doubles, consistency, mental, stamina } (0–100)
 * ctx: { form (Fähigkeitspunkte, ±), pressure (0–1), fatigue (Fähigkeitspunkte ≥ 0) }
 */
export function throwModel(player, aim, ctx = {}) {
  const ratings = player.ratings;
  const aimHit = hitAt(aim.x, aim.y);
  const finishing = aimHit.isDouble; // Doppel oder Bullseye anvisiert
  const base = finishing ? ratings.doubles : ratings.scoring;
  const rating = clamp(
    base + (ctx.form ?? 0) - pressureMalus(ctx.pressure ?? 0, ratings.mental) * (ctx.pressureFactor ?? 1) - (ctx.fatigue ?? 0),
    1,
    100,
  );
  const sigma = sigmaFor(rating);
  const wobble = 0.05 + 0.3 * (1 - clamp(ratings.consistency, 0, 100) / 100);
  return { rating, sigmaX: sigma, sigmaY: sigma * VERTICAL_FACTOR, wobble, finishing };
}

/** Würfelt einen Wurf. Gibt Treffpunkt in mm und das getroffene Feld zurück. */
export function sampleThrow(player, aim, ctx, rng) {
  const m = throwModel(player, aim, ctx);
  // Lognormaler Faktor mit Erwartungswert 1 für die Streuung
  const f = Math.exp(m.wobble * rng.gauss() - (m.wobble * m.wobble) / 2);
  const x = aim.x + m.sigmaX * f * rng.gauss();
  const y = aim.y + m.sigmaY * f * rng.gauss();
  return { x, y, hit: hitAt(x, y), model: m };
}

/**
 * Trefferchancen für ein Ziel (Monte-Carlo, feste Seeds → stabile Anzeige).
 * Mit `remaining` zusätzlich Bust- und Checkout-Wahrscheinlichkeit für diesen einen Dart.
 */
export function analyzeAim(player, aim, ctx, { remaining = null, n = 2000 } = {}) {
  const seed = (Math.round(aim.x * 4) * 73856093) ^ (Math.round(aim.y * 4) * 19349663);
  const rng = createRng(seed);
  const counts = new Map();
  let bust = 0;
  let checkout = 0;
  let total = 0;
  let model = null;
  for (let i = 0; i < n; i++) {
    const t = sampleThrow(player, aim, ctx, rng);
    model = t.model;
    counts.set(t.hit.label, (counts.get(t.hit.label) ?? 0) + 1);
    total += t.hit.score;
    if (remaining !== null) {
      const e = evaluateDart(remaining, t.hit);
      if (e.bust) bust++;
      if (e.checkout) checkout++;
    }
  }
  const outcomes = [...counts.entries()]
    .map(([label, c]) => ({ label, p: c / n }))
    .sort((a, b) => b.p - a.p);
  return {
    outcomes,
    expected: total / n,
    pBust: remaining === null ? null : bust / n,
    pCheckout: remaining === null ? null : checkout / n,
    sigma: model.sigmaX,
    sigmaY: model.sigmaY,
    rating: model.rating,
  };
}
