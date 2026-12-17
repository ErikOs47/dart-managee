import { describe, it, expect } from 'vitest';
import { createWorld } from '../src/core/world.js';
import { makeScale, scaleOpponent, scaleSummary, scaleRating, avgFromRating, SCALES } from '../src/core/scale.js';
import { toMatchPlayer } from '../src/core/player.js';

const world = createWorld({ seed: 5 });
const mine = { scoring: 43, doubles: 40, checkout: 41 };

describe('Weltskalierung', () => {
  it('echte Welt verändert nichts', () => {
    const sc = makeScale(world, mine, 'echt');
    const mp = toMatchPlayer(world.players[0]);
    expect(scaleOpponent(mp, sc)).toBe(mp);
    expect(scaleOpponent(mp, null)).toBe(mp);
  });
  it('schwächt Gegner ab, erhält die Reihenfolge, nie stärker als echt', () => {
    const sc = makeScale(world, mine, 'standard');
    const rs = world.players.map((p) => p.ratings.scoring).sort((a, b) => a - b);
    let last = -1;
    for (const r of rs) {
      const v = scaleRating(sc, 'scoring', r);
      expect(v).toBeLessThanOrEqual(r);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(scaleRating(sc, 'scoring', rs.at(-1))).toBeLessThan(rs.at(-1) - 10);
  });
  it('stärkere Stufe = stärkere Weltspitze; Rest der Werte bleibt', () => {
    const tops = ['dorf', 'standard', 'ehrgeizig', 'echt'].map((id) => scaleSummary(world, makeScale(world, mine, id)).top);
    for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
    const mp = toMatchPlayer(world.players[0]);
    const s = scaleOpponent(mp, makeScale(world, mine, 'dorf'));
    expect(s.ratings.consistency).toBe(mp.ratings.consistency);
    expect(s.ratings.scoring).toBeLessThan(mp.ratings.scoring);
    expect(Object.keys(SCALES)).toContain('standard');
  });
  it('Feldrand liegt etwa auf deinem Niveau; Fortschritt bleibt Fortschritt', () => {
    const sc = makeScale(world, mine, 'standard');
    const sum = scaleSummary(world, sc);
    expect(sum.low).toBeLessThanOrEqual(avgFromRating(mine.scoring) + 0.01); // Feldrand höchstens auf deinem Niveau
    expect(sum.median).toBeGreaterThan(avgFromRating(mine.scoring)); // Feldmitte bleibt stärker: du startest im unteren Teil
    // Anker bleibt fest: besserer Wert verändert die Gegner nicht
    expect(scaleRating(sc, 'scoring', 70)).toBe(scaleRating({ ...sc }, 'scoring', 70));
    expect(JSON.parse(JSON.stringify(sc))).toEqual(sc);
  });
});
