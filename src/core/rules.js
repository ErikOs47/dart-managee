// Regeln für einen einzelnen Dart bei x01 mit Double-Out (Standard: 501).

/**
 * Wertet einen Dart aus.
 * Bust: unter 0, auf genau 1 (nicht mehr beendbar) oder auf 0 ohne Doppel/Bull.
 * Bei Bust bleibt der Restwert am Anfang der Aufnahme (das regelt die Matchengine).
 */
export function evaluateDart(before, hit, doubleOut = true) {
  const after = before - hit.score;
  if (after < 0) return { after: before, bust: true, checkout: false, reason: 'unter-null' };
  if (doubleOut && after === 1) return { after: before, bust: true, checkout: false, reason: 'rest-eins' };
  if (after === 0) {
    if (doubleOut && !hit.isDouble) return { after: before, bust: true, checkout: false, reason: 'kein-doppel' };
    return { after: 0, bust: false, checkout: true, reason: null };
  }
  return { after, bust: false, checkout: false, reason: null };
}

/** Kann der nächste Dart den Rest mit einem Doppel (oder Bull) beenden? Zählt als Doppelversuch. */
export function isDoubleAttempt(remaining) {
  return remaining === 50 || (remaining >= 2 && remaining <= 40 && remaining % 2 === 0);
}
