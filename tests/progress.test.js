import { describe, it, expect } from 'vitest';
import { progress, METRICS, METRIC_ORDER } from '../src/core/progress.js';

const career = {
  week: 20,
  real: { sessions: [
    { week: 2, kind: 'practice', darts: 300, points: 5000, tries: 20, hits: 2, c180: 0 },
    { week: 10, kind: 'match', darts: 90, points: 2700, tries: 10, hits: 3, c180: 1 },
    { week: 18, kind: 'match', darts: 90, points: 3000, tries: 10, hits: 4, c180: 2 },
    { week: 19, kind: 'drill', darts: 60, points: 0, tries: 30, hits: 9, dblOnly: true, c180: 0 },
    { week: 19, kind: 'drill', darts: 99, points: 0, tries: 0, hits: 0, info: true },
  ] },
  matches: [{ week: 18, f9p: 300, f9d: 9 }, { week: 10, f9p: 150, f9d: 9 }, { week: 3 }],
};

describe('Fortschritt', () => {
  it('Average: nur Sitzungen mit Punkten, ohne Doppel-/Info-Übungen', () => {
    const p = progress(career, 'avg', 'all');
    expect(p.n).toBe(3);
    expect(p.value).toBeCloseTo(((5000 + 2700 + 3000) / 480) * 3, 5);
    expect(p.points.map((x) => x.week)).toEqual([2, 10, 18]);
  });
  it('Zeitraum und Vorperiode', () => {
    const p = progress(career, '13w'.length ? 'avg' : 'avg', '4w');
    expect(p.n).toBe(1);          // nur Woche 18 im Fenster (16, 20]
    expect(p.value).toBeCloseTo(100, 5);
    expect(p.prev).toBeNull();    // Fenster (12, 16] ohne Daten
    const q = progress(career, 'avg', '13w');
    expect(q.n).toBe(2);          // (7, 20]
    expect(q.prev).toBeCloseTo(((5000) / 300) * 3, 5); // (-6, 7]: Woche 2
    expect(q.delta).toBeCloseTo(q.value - q.prev, 5);
  });
  it('Doppelquote zählt auch Doppelübungen', () => {
    const p = progress(career, 'dbl', 'all');
    expect(p.value).toBeCloseTo(((2 + 3 + 4 + 9) / (20 + 10 + 10 + 30)) * 100, 5);
  });
  it('First 9 aus der Chronik, 180er und Darts als Summen', () => {
    expect(progress(career, 'f9', 'all').value).toBeCloseTo((450 / 18) * 3, 5);
    expect(progress(career, 'c180', 'all').value).toBe(3);
    expect(progress(career, 'darts', 'all').value).toBe(300 + 90 + 90 + 60 + 99);
  });
  it('leere Daten und JSON-Sicherheit', () => {
    for (const id of METRIC_ORDER) { const p = progress({ week: 5, real: { sessions: [] }, matches: [] }, id, 'all'); expect(p.value).toBeNull(); expect(p.points).toEqual([]); }
    expect(Object.keys(METRICS)).toEqual(METRIC_ORDER);
  });
});
