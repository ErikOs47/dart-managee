import { describe, it, expect } from 'vitest';
import { RealMatch } from '../src/core/reallife.js';

describe('Gegneraufnahmen zum Vorführen', () => {
  it('liefern den Stand vor jeder Aufnahme, und die Darts ergeben den Stand danach', () => {
    const r = { scoring: 90, doubles: 90, consistency: 60, mental: 60, stamina: 60 };
    const m = new RealMatch({ players: [{ id: 'a', name: 'A', ratings: r }, { id: 'b', name: 'B', ratings: r }], format: { setsToWin: 2, legsToWinSet: 2 }, seed: 5, firstThrower: 1 });
    let n = 0; let legs = 0; let sets = 0;
    for (let i = 0; i < 200 && !m.finished; i++) {
      const visits = m.runOpponent();
      visits.forEach((v, k) => {
        n++;
        expect(v.before.remaining[1]).toBe(v.turn.start);
        const left = v.turn.start - (v.turn.bust ? 0 : v.darts.reduce((a, d) => a + d.hit.score, 0));
        const after = visits[k + 1]?.before.remaining[1] ?? (m.finished ? 0 : m.remaining[1]);
        if (v.legWon) { legs++; sets += v.setWon ? 1 : 0; expect(left).toBe(0); } else expect(left).toBe(after);
      });
      if (!m.finished) m.enterVisit(0);
    }
    expect(m.winner).toBe(1);
    expect(n).toBeGreaterThan(10);
    expect([legs, sets]).toEqual([4, 2]);
  });
});
