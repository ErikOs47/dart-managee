// Geometrie der Dartscheibe (Turnierscheibe, Maße in mm, Ursprung = Bull,
// x nach rechts, y nach unten wie in SVG). Maße nach WDF/PDC-Regelwerk.

// Reihenfolge der Segmente im Uhrzeigersinn, 20 oben.
export const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export const R = {
  bull: 6.35, // Bullseye (50)
  outerBull: 15.9, // 25er-Ring
  tripleIn: 99,
  tripleOut: 107,
  doubleIn: 162,
  doubleOut: 170,
};

const SEG_ANGLE = 18;

/** Index (0–19) des Segments an Position (x, y); 0 = Segment 20 oben. */
export function segmentIndexAt(x, y) {
  let deg = (Math.atan2(x, -y) * 180) / Math.PI; // 0° = oben, im Uhrzeigersinn
  if (deg < 0) deg += 360;
  return Math.floor(((deg + SEG_ANGLE / 2) % 360) / SEG_ANGLE);
}

const MISS = Object.freeze({
  ring: 'miss', area: null, segment: null, multiplier: 0, score: 0, isDouble: false, label: 'MISS',
});

function make(ring, area, segment, multiplier, score, isDouble, label) {
  return { ring, area, segment, multiplier, score, isDouble, label };
}

/**
 * Was trifft ein Dart an (x, y)?
 * isDouble gilt auch für das Bullseye (zählt beim Double-Out als Doppel).
 */
export function hitAt(x, y) {
  const r = Math.hypot(x, y);
  if (!(r <= R.doubleOut)) return MISS; // auch NaN → Fehlwurf
  if (r <= R.bull) return make('bull', null, null, 2, 50, true, 'BULL');
  if (r <= R.outerBull) return make('outer-bull', null, null, 1, 25, false, '25');
  const n = SEGMENTS[segmentIndexAt(x, y)];
  if (r > R.doubleIn) return make('double', null, n, 2, 2 * n, true, `D${n}`);
  if (r > R.tripleOut) return make('single', 'outer', n, 1, n, false, `S${n}`);
  if (r > R.tripleIn) return make('triple', null, n, 3, 3 * n, false, `T${n}`);
  return make('single', 'inner', n, 1, n, false, `S${n}`);
}

/** Treffer ohne Koordinaten (Feld-Eingabe): segment 1–20 mit multiplier 1–3, 'bull' (50), 'outer' (25) oder 'miss'. */
export function makeHit(segment, multiplier = 1) {
  if (segment === 'miss') return MISS;
  if (segment === 'bull') return make('bull', null, null, 2, 50, true, 'BULL');
  if (segment === 'outer') return make('outer-bull', null, null, 1, 25, false, '25');
  const n = Number(segment);
  if (!(n >= 1 && n <= 20)) throw new Error('Segment 1–20');
  if (multiplier === 3) return make('triple', null, n, 3, 3 * n, false, `T${n}`);
  if (multiplier === 2) return make('double', null, n, 2, 2 * n, true, `D${n}`);
  return make('single', 'outer', n, 1, n, false, `S${n}`);
}
