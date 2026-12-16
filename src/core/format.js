// Satzregeln (reine Logik): Standard „erster auf n Legs“, im Entscheidungssatz optional zwei Legs Vorsprung
// (`twoClear`, wie bei der WM). Annahme: Bei Gleichstand auf `legsToWinSet + 2` entscheidet das nächste Leg
// (Sudden Death), damit der Satz endlich bleibt; der genaue Wert ist nicht belegt.

/** Entscheidungssatz: beide Spieler haben einen Satz zum Matchsieg weniger. */
export const isDecidingSet = (sets, format) => format.setsToWin > 1 && sets[0] === format.setsToWin - 1 && sets[1] === format.setsToWin - 1;

/** Ist der Satz mit dem Stand legsP : legsO für P gewonnen? */
export function setWon(legsP, legsO, format, deciding) {
  const need = format.legsToWinSet;
  if (!format.twoClear || !deciding) return legsP >= need;
  return (legsP >= need && legsP - legsO >= 2) || legsP > need + 2;
}

/** Normalisiertes Format (nur bekannte Felder). */
export const normalizeFormat = (f) => ({ setsToWin: f.setsToWin, legsToWinSet: f.legsToWinSet, ...(f.twoClear ? { twoClear: true } : {}) });
