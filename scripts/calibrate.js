// Kalibrierung: Wie hoch ist der 3-Dart-Average bei welcher Fähigkeit?
// Aufruf: npm run calibrate
import { Match } from '../src/core/match.js';
import { autoPlay } from '../src/core/sim.js';

const profile = (n, r) => ({ id: n, name: n, ratings: { scoring: r, doubles: r, consistency: 70, mental: 70, stamina: 70 } });

console.log('Fähigkeit  Average  First9  Doppel%  180er/Leg  Darts/Leg');
for (const r of [10, 20, 30, 40, 50, 60, 70, 80, 85, 90, 95, 100]) {
  let darts = 0, points = 0, legs = 0, att = 0, hit = 0, c180 = 0, f9 = 0, f9n = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const m = new Match({ players: [profile('a', r), profile('b', r)], format: { setsToWin: 1, legsToWinSet: 3 }, seed });
    autoPlay(m, 'match');
    const [s] = m.stats;
    darts += s.darts; points += s.points; legs += s.legsWon; att += s.doubleAttempts; hit += s.doubleHits; c180 += s.c180;
    f9 += s.first9Avg; f9n++;
  }
  console.log(
    String(r).padStart(9),
    (points / darts * 3).toFixed(1).padStart(8),
    (f9 / f9n).toFixed(1).padStart(7),
    ((hit / att) * 100).toFixed(1).padStart(8),
    (c180 / Math.max(1, legs)).toFixed(3).padStart(10),
    (darts / Math.max(1, legs)).toFixed(1).padStart(10),
  );
}
