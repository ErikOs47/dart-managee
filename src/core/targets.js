// Zielfelder ("Spec"): was ein Spieler anvisieren kann, und wohin er dafür zielt.
import { SEGMENTS, R } from './board.js';

const RADIUS = {
  T: (R.tripleIn + R.tripleOut) / 2, // Mitte des Triple-Rings
  D: (R.doubleIn + R.doubleOut) / 2, // Mitte des Doppel-Rings
  S: (R.tripleOut + R.doubleIn) / 2, // großes (äußeres) Single-Feld
  SI: (R.outerBull + R.tripleIn) / 2, // inneres Single-Feld
};

/** kind: 'S' | 'D' | 'T' (n = 1–20), 'OB' (25), 'B' (Bullseye, 50) */
export function makeSpec(kind, n = 0) {
  const score = { S: n, D: 2 * n, T: 3 * n, OB: 25, B: 50 }[kind];
  const label = { S: `S${n}`, D: `D${n}`, T: `T${n}`, OB: '25', B: 'BULL' }[kind];
  return { kind, n, score, isDouble: kind === 'D' || kind === 'B', label };
}

/** Alle 62 anvisierbaren Felder, in Vorzugsreihenfolge (für Checkout-Suche). */
export const ALL_SPECS = (() => {
  const order = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
  return [
    ...order.map((n) => makeSpec('T', n)),
    ...order.map((n) => makeSpec('S', n)),
    ...order.map((n) => makeSpec('D', n)),
    makeSpec('OB'),
    makeSpec('B'),
  ];
})();

function polar(radius, segment) {
  const idx = SEGMENTS.indexOf(segment);
  const a = (idx * 18 * Math.PI) / 180;
  return { x: radius * Math.sin(a), y: -radius * Math.cos(a) };
}

/** Zielpunkt (mm) in der Mitte des Feldes. */
export function targetPoint(spec) {
  if (spec.kind === 'B') return { x: 0, y: 0 };
  if (spec.kind === 'OB') return { x: 0, y: -(R.bull + R.outerBull) / 2 };
  return polar(RADIUS[spec.kind], spec.n);
}

/** Zielpunkt zu einem getroffenen/angeklickten Feld (Mitte der Fläche). */
export function snapPoint(hit) {
  switch (hit.ring) {
    case 'bull': return { x: 0, y: 0 };
    case 'outer-bull': return targetPoint({ kind: 'OB' });
    case 'double': return polar(RADIUS.D, hit.segment);
    case 'triple': return polar(RADIUS.T, hit.segment);
    case 'single': return polar(hit.area === 'inner' ? RADIUS.SI : RADIUS.S, hit.segment);
    default: return null; // Fehlwurf/außerhalb: kein Einrasten
  }
}

/** Spec, die zu einem Treffer passt (für Anzeige). */
export function specOfHit(hit) {
  switch (hit.ring) {
    case 'bull': return makeSpec('B');
    case 'outer-bull': return makeSpec('OB');
    case 'double': return makeSpec('D', hit.segment);
    case 'triple': return makeSpec('T', hit.segment);
    case 'single': return makeSpec('S', hit.segment);
    default: return null;
  }
}
