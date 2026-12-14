// Checkout-Wege: bester Weg (Double-Out) für jeden Rest bis 170 in 1–3 Darts.
// Brute-Force über alle Dartkombinationen, einmalig berechnet; Auswahl nach
// (1) wenigste Darts, (2) niedrigste "Schwierigkeit" laut Kostentabelle.
import { ALL_SPECS } from './targets.js';

const DOUBLE_COST = { 20: 0, 16: 0.1, 10: 0.3, 8: 0.4, 12: 0.7, 18: 0.8, 4: 0.9, 6: 1, 14: 1, 2: 1.1 };

function dartCost(spec, isLast) {
  if (isLast) return spec.kind === 'B' ? 0.6 : (DOUBLE_COST[spec.n] ?? 1.3);
  switch (spec.kind) {
    case 'T': return spec.n >= 17 ? (20 - spec.n) * 0.5 : 2 + (17 - spec.n) * 0.1;
    case 'S': return 1 + (20 - spec.n) * 0.02;
    case 'B': return 1.2;
    default: return 2.5; // Doppel oder 25 als Zwischendart
  }
}

const DOUBLES = ALL_SPECS.filter((s) => s.isDouble);
// BEST[rest][anzahlDarts] = { darts: [spec…], cost }
const BEST = [];

function consider(rest, route) {
  if (rest < 2 || rest > 170) return;
  const n = route.length;
  const cost = route.reduce((sum, s, i) => sum + dartCost(s, i === n - 1), 0);
  const slot = (BEST[rest] ??= [null, null, null, null]);
  if (!slot[n] || cost < slot[n].cost - 1e-9) slot[n] = { darts: route, cost };
}

let built = false;
function build() {
  if (built) return;
  built = true;
  for (const d of DOUBLES) consider(d.score, [d]);
  for (const a of ALL_SPECS) {
    for (const d of DOUBLES) consider(a.score + d.score, [a, d]);
  }
  for (const a of ALL_SPECS) {
    for (const b of ALL_SPECS) {
      for (const d of DOUBLES) consider(a.score + b.score + d.score, [a, b, d]);
    }
  }
}

/**
 * Bester Weg zum Beenden von `rest` mit höchstens `maxDarts` Darts, oder null.
 * Rückgabe: Array von Specs (letzter ist ein Doppel/Bull).
 */
export function checkoutRoute(rest, maxDarts = 3) {
  const best = checkoutRouteInfo(rest, maxDarts);
  return best ? best.darts : null;
}

/** Wie checkoutRoute, mit Kosten: { darts, cost } oder null. */
export function checkoutRouteInfo(rest, maxDarts = 3) {
  build();
  const slot = BEST[rest];
  if (!slot) return null;
  for (let n = 1; n <= Math.min(3, maxDarts); n++) if (slot[n]) return slot[n];
  return null;
}

export function canCheckout(rest, maxDarts = 3) {
  return checkoutRouteInfo(rest, maxDarts) !== null;
}

// --- Checkout-Wissen ---------------------------------------------------------
// Ein Spieler kennt die Wege nur so gut, wie sein Wert „Checkout“ (0–100) erlaubt.
// Die Schwierigkeit eines Rests ergibt sich aus dem besten Weg (Darts, Kosten);
// ein Spieler kennt alle Rests bis zu einem Schwierigkeits-Perzentil. Direkte Doppel
// (Rest 2–40 gerade, 50) kennt jeder. Deterministisch: gleiches Wissen → gleiche Menge.
let known = null;
function buildKnowledge() {
  if (known) return known;
  build();
  const rows = [];
  for (let r = 2; r <= 170; r++) {
    const info = checkoutRouteInfo(r, 3);
    if (info) rows.push({ rest: r, difficulty: info.darts.length * 10 + info.cost });
  }
  rows.sort((a, b) => a.difficulty - b.difficulty || a.rest - b.rest);
  known = new Map(rows.map((row, i) => [row.rest, (i + 1) / rows.length]));
  return known;
}

/** Anteil aller Finishs (0–1), den ein Spieler mit diesem Wissen kennt. */
export function knownShare(knowledge) {
  return Math.min(1, 0.25 + 0.85 * Math.min(100, Math.max(0, knowledge)) / 100);
}

/** Kennt ein Spieler mit Checkout-Wissen `knowledge` den Weg für `rest`? */
export function routeKnown(rest, knowledge = 100) {
  const info = checkoutRouteInfo(rest, 3);
  if (!info) return false;
  if (info.darts.length === 1) return true; // direktes Doppel/Bull
  return buildKnowledge().get(rest) <= knownShare(knowledge) + 1e-9;
}
