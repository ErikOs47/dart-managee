import { describe, it, expect } from 'vitest';
import { Match } from '../src/core/match.js';
import { autoPlay, aiThrow } from '../src/core/sim.js';

const ratings = (r) => ({ scoring: r, doubles: r - 5, consistency: 65, mental: 60, stamina: 60 });
const mk = (seed = 4) => new Match({
  players: [{ id: 'a', name: 'A', ratings: ratings(70) }, { id: 'b', name: 'B', ratings: ratings(65) }],
  format: { setsToWin: 2, legsToWinSet: 2 }, seed,
});

describe('Speichern und Laden', () => {
  it('geladenes Match spielt exakt gleich weiter wie das Original (inkl. Zufall)', () => {
    const a = mk();
    for (let i = 0; i < 37; i++) aiThrow(a); // mitten in einer Aufnahme
    const saved = JSON.parse(JSON.stringify(a)); // wirklich über JSON
    const b = Match.fromJSON(saved);
    expect(b.remaining).toEqual(a.remaining);
    expect(b.current).toBe(a.current);
    expect(b.dartsLeft).toBe(a.dartsLeft);
    autoPlay(a); autoPlay(b);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(b.winner).toBe(a.winner);
  });

  it('gleicher Seed ergibt dasselbe Match, anderer Seed ein anderes', () => {
    const a = mk(9), b = mk(9), c = mk(10);
    autoPlay(a); autoPlay(b); autoPlay(c);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });
});
