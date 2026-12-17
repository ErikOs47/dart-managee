import { describe, it, expect } from 'vitest';
import { makeMatchRecord, recordMatch, recordsOf, headToHead, titlesOf, trendOf, MAX_MATCHES } from '../src/core/history.js';
import { createReal, addSession, practiceSession } from '../src/core/reallife.js';

const st = (o = {}) => ({ darts: 90, points: 1500, doubleAttempts: 10, doubleHits: 3, c180: 0, highestFinish: 0, bestLeg: null, ...o });
const m = (o) => makeMatchRecord({ week: 1, opp: 'a', name: 'Anna', won: true, legs: [3, 1], ...o });

describe('Chronik', () => {
  it('makeMatchRecord übernimmt Statistik nur mit Würfen', () => {
    expect(m({}).avg).toBeUndefined();
    const r = m({ stats: st({ highestFinish: 96, bestLeg: 15, c180: 1 }) });
    expect(r.avg).toBeCloseTo(50, 5);
    expect(r).toMatchObject({ hf: 96, bl: 15, c180: 1, tries: 10, hits: 3 });
    expect(m({ stats: st({ darts: 0 }) }).avg).toBeUndefined();
  });
  it('recordMatch begrenzt die Liste', () => {
    let c = {};
    for (let i = 0; i < MAX_MATCHES + 5; i++) c = recordMatch(c, m({ week: i }));
    expect(c.matches).toHaveLength(MAX_MATCHES);
    expect(c.matches[0].week).toBe(5);
  });
});

describe('Rekorde', () => {
  const list = [
    m({ week: 1, won: true, stats: st({ points: 1500, highestFinish: 60, bestLeg: 21 }) }),
    m({ week: 2, won: true, stats: st({ points: 2400, highestFinish: 121, bestLeg: 15, c180: 2 }) }),
    m({ week: 3, won: false, stats: st({ points: 1200, c180: 1 }) }),
    m({ week: 4, won: true }),
    m({ week: 5, won: true }),
    m({ week: 6, won: true }),
  ];
  it('Bestwerte, Serien, Bilanz', () => {
    const r = recordsOf(list);
    expect(r).toMatchObject({ played: 6, won: 5, lost: 1, longestStreak: 3, streak: 3, total180: 3 });
    expect(r.winRate).toBeCloseTo(5 / 6, 5);
    expect(r.bestAvg).toMatchObject({ week: 2 });
    expect(r.bestAvg.value).toBeCloseTo(80, 5);
    expect(r.highestFinish).toMatchObject({ value: 121, week: 2 });
    expect(r.bestLeg).toMatchObject({ value: 15, week: 2 });
    expect(r.most180).toMatchObject({ value: 2 });
  });
  it('leere Liste', () => {
    expect(recordsOf([])).toMatchObject({ played: 0, winRate: null, bestAvg: null });
  });
  it('sehr kurze Matches zählen nicht als Average-Rekord', () => {
    expect(recordsOf([m({ stats: st({ darts: 12, points: 400 }) })]).bestAvg).toBeNull();
  });
});

describe('Bilanz gegen Gegner', () => {
  it('zählt Siege, Legs und Form; ab drei Duellen Rivale', () => {
    const list = [m({ opp: 'a', won: true }), m({ opp: 'b', name: 'Bob', won: false, legs: [1, 3] }), m({ opp: 'a', won: false, legs: [2, 3] }), m({ opp: 'a', won: true })];
    const h = headToHead(list);
    expect(h[0]).toMatchObject({ id: 'a', played: 3, won: 2, lost: 1, legsFor: 8, legsAgainst: 5, form: 'SNS', rival: true });
    expect(h[1]).toMatchObject({ id: 'b', rival: false });
  });
});

describe('Titel und Verlauf', () => {
  it('Titel nur eigene Turniersiege', () => {
    const t = titlesOf([{ week: 3, name: 'Amateur Open', tier: 1, winnerId: 'me', human: { prize: 100 } }, { week: 4, name: 'X', tier: 1, winnerId: 'z' }, { week: 5, name: 'Y', tier: 0, winnerId: 'me' }]);
    expect(t).toEqual([{ week: 3, name: 'Amateur Open', prize: 100 }]);
  });
  it('trendOf: Schätzung je Woche mit Daten, steigt mit besseren Sitzungen', () => {
    let real = createReal({ test: true });
    real = addSession(real, { ...practiceSession(0, { darts: 300, points: 4000, tries: 30, hits: 4 }), kind: 'test' });
    real = addSession(real, practiceSession(10, { darts: 1200, points: 24000, tries: 120, hits: 36 }));
    const t = trendOf(real, [m({ week: 10, stats: st() })]);
    expect(t.points.map((p) => p.week)).toEqual([0, 10]);
    expect(t.points[1].avg).toBeGreaterThan(t.points[0].avg);
    expect(t.dots).toHaveLength(1);
    expect(trendOf(null).points).toEqual([]);
  });
});
