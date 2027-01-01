// Statistik, abgeleitet aus den Aufnahmen (turns). Keine eigene Buchführung:
// So kann sie nicht von der Matchlogik abweichen und ist leicht testbar.
import { isDoubleAttempt } from './rules.js';

const empty = () => ({
  darts: 0, points: 0, turns: 0,
  avg3: 0, first9Avg: 0, first3Avg: 0,
  first3Points: 0, first3Visits: 0, first9Points: 0, first9Darts: 0, // Rohsummen für Zeiträume: erste Aufnahme und erste 9 Darts je Leg
  c60: 0, c100: 0, c140: 0, c180: 0, // Aufnahmen 60–99, 100–139, 140–179, genau 180
  legsWon: 0, doubleAttempts: 0, doubleHits: 0, checkoutPct: null,
  highestFinish: 0, bestLeg: null, nineDarters: 0,
  busts: 0,
});

/**
 * turns: Aufnahmen { player, legNumber, start, score, bust, checkout, darts: [{ before, ... }] }
 * Durchschnitt = Punkte / geworfene Darts × 3; Bust-Aufnahmen zählen 0 Punkte, ihre Darts aber mit.
 */
export function computeStats(turns, playerCount = 2) {
  const s = Array.from({ length: playerCount }, empty);
  const first9 = Array.from({ length: playerCount }, () => ({ points: 0, darts: 0 }));
  const legDarts = new Map(); // `${player}:${legNumber}` → Darts im Leg
  const legTurnNo = new Map(); // `${player}:${legNumber}` → bisherige Aufnahmen im Leg

  for (const t of turns) {
    const st = s[t.player];
    const key = `${t.player}:${t.legNumber}`;
    const nTurn = legTurnNo.get(key) ?? 0;
    legTurnNo.set(key, nTurn + 1);
    legDarts.set(key, (legDarts.get(key) ?? 0) + t.darts.length);

    st.turns++;
    st.darts += t.darts.length;
    st.points += t.score;
    if (t.bust) st.busts++;
    if (nTurn < 3) {
      first9[t.player].points += t.score;
      first9[t.player].darts += t.darts.length;
    }
    if (nTurn === 0) { st.first3Points += t.score; st.first3Visits++; }
    if (t.score === 180) st.c180++;
    else if (t.score >= 140) st.c140++;
    else if (t.score >= 100) st.c100++;
    else if (t.score >= 60) st.c60++;

    for (const d of t.darts) {
      if (isDoubleAttempt(d.before)) {
        st.doubleAttempts++;
        if (d.checkout) st.doubleHits++;
      }
    }
    if (t.checkout) {
      st.legsWon++;
      st.highestFinish = Math.max(st.highestFinish, t.start);
      const n = legDarts.get(key);
      if (st.bestLeg === null || n < st.bestLeg) st.bestLeg = n;
      if (n === 9 && t.legStart === 501) st.nineDarters++; // Neun-Darter nur im 501
    }
  }

  s.forEach((st, i) => {
    st.avg3 = st.darts ? (st.points / st.darts) * 3 : 0;
    st.first9Avg = first9[i].darts ? (first9[i].points / first9[i].darts) * 3 : 0;
    st.first9Points = first9[i].points;
    st.first9Darts = first9[i].darts;
    st.first3Avg = st.first3Visits ? st.first3Points / st.first3Visits : 0;
    st.checkoutPct = st.doubleAttempts ? st.doubleHits / st.doubleAttempts : null;
  });
  return s;
}

/** 3-Dart-Average eines Spielers in einem Leg, nur abgeschlossene Aufnahmen; null vor der ersten. */
export function legAverage(turns, player, legNumber) {
  let points = 0;
  let darts = 0;
  for (const t of turns) if (t.player === player && t.legNumber === legNumber) { points += t.score; darts += t.darts.length; }
  return darts ? (points / darts) * 3 : null;
}
