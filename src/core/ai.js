// KI-Zielwahl: was visiert ein Spieler bei Rest `remaining` mit `dartsLeft` Darts an?
// Die KI wählt nur das Ziel; wohin der Dart fliegt, bestimmt das Wurfmodell (throw.js).
import { ALL_SPECS, makeSpec, targetPoint } from './targets.js';
import { checkoutRoute, checkoutRouteInfo, routeKnown } from './checkout.js';

/**
 * style:
 *  - scoringTarget: 20 oder 19 (Hauptziel beim Scoren)
 *  - favDouble: Lieblingsdoppel beim Vorbereiten des Finishs (z. B. 16, 20, 8)
 *  - aggression 0–1: ab 0,5 werden auch schwere Finishs (≥ 2 Treble/Bull) probiert
 *  - checkout 0–100 (optional, Standard 100): Checkout-Wissen; unbekannte Wege werden nicht gespielt,
 *    der Spieler bereitet stattdessen auf einen bekannten Rest vor
 */
export const DEFAULT_STYLE = { scoringTarget: 20, favDouble: 16, aggression: 0.6 };

const isHard = (s) => s.kind === 'T' || s.kind === 'B';

function acceptsRoute(route, style) {
  if (route.length === 1) return true;
  const hard = route.slice(0, -1).filter(isHard).length;
  return hard < 2 || style.aggression >= 0.5;
}

// Bevorzugte Ziele beim Vorbereiten: Treble zuerst, dann große Singles
const SETUP_PENALTY = (s) => {
  if (s.kind === 'T') return (20 - s.n) * 0.05;
  if (s.kind === 'S') return 0.6;
  if (s.kind === 'B') return 0.4;
  return 3; // Doppel/25 als Vorbereitung unnatürlich
};

function setupTarget(remaining, dartsLeft, style) {
  // Nach diesem Dart bleiben noch dartsLeft-1 Darts; beim letzten Dart zählt die nächste Aufnahme.
  const need = dartsLeft > 1 ? dartsLeft - 1 : 3;
  let best = null;
  let bestValue = Infinity;
  for (const s of ALL_SPECS) {
    const rest = remaining - s.score;
    if (rest < 2) continue; // Bust-Gefahr bei sicherem Treffer
    const info = checkoutRouteInfo(rest, need);
    if (!info || !routeKnown(rest, style.checkout ?? 100)) continue;
    const last = info.darts.at(-1);
    const bias = last.kind === 'D' && last.n === style.favDouble ? -0.5 : 0;
    const value = info.darts.length * 10 + info.cost + SETUP_PENALTY(s) + bias;
    if (value < bestValue) { bestValue = value; best = s; }
  }
  if (best) return best;
  // Kein Ziel führt zu einem Finish-Weg: möglichst viel holen, ohne zu bursten
  for (const s of ALL_SPECS) {
    if (remaining - s.score >= 2 && s.kind === 'T') return s; // T20 zuerst (ALL_SPECS-Reihenfolge)
  }
  return makeSpec('S', Math.max(1, Math.min(20, remaining - 2)));
}

function scoringTarget(style) {
  return makeSpec('T', style.scoringTarget);
}

/** Wählt das anzuvisierende Feld (Spec). */
export function chooseTarget(remaining, dartsLeft, style = DEFAULT_STYLE) {
  const st = { ...DEFAULT_STYLE, ...style };
  if (remaining > 170) return scoringTarget(st);
  const route = routeKnown(remaining, st.checkout ?? 100) ? checkoutRoute(remaining, dartsLeft) : null;
  if (route && acceptsRoute(route, st)) return route[0];
  return setupTarget(remaining, dartsLeft, st);
}

/** Zielpunkt (mm) für die aktuelle Lage eines Matches. */
export function chooseAim(match, p = match.current) {
  const pl = match.players[p];
  const style = { ...pl.style, checkout: pl.ratings.checkout ?? pl.style?.checkout };
  const spec = chooseTarget(match.remaining[p], p === match.current ? match.dartsLeft : 3, style);
  return { spec, point: targetPoint(spec) };
}
