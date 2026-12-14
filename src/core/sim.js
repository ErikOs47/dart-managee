// Automatische Simulation: die KI wirft für einen oder beide Spieler.
import { Match } from './match.js';
import { chooseAim } from './ai.js';

/** Ein Dart des aktuellen Spielers per KI. Gibt das Ereignis zurück. */
export function aiThrow(match) {
  return match.throwAt(chooseAim(match).point);
}

/**
 * Spielt bis `until` ('turn' | 'leg' | 'match') automatisch.
 * Für den Matchverlauf zählt nur die Zielwahl der KI; Würfe laufen wie bei echten Spielern.
 */
export function autoPlay(match, until = 'match', maxDarts = 20000) {
  const startLeg = match.legNumber;
  const startPlayer = match.current;
  const startTurns = match.turns.length;
  for (let i = 0; i < maxDarts && !match.finished; i++) {
    aiThrow(match);
    if (until === 'turn' && match.turns.length > startTurns) return;
    if (until === 'leg' && match.legNumber > startLeg) return;
  }
  if (!match.finished && until === 'match') throw new Error('Simulation ohne Ende');
  void startPlayer;
}

export function simulateMatch({ players, format, seed = 1, firstThrower = 0 }) {
  const m = new Match({ players, format, seed, firstThrower });
  autoPlay(m, 'match');
  return m;
}
