import { describe, it, expect } from 'vitest';
import { weekStart, weekAt, monthOfWeek, monthRows, monthLabel, weekRange, START_YEAR } from '../src/core/gamecal.js';

describe('Spielkalender', () => {
  it('Wochen beginnen montags und sind sieben Tage lang', () => {
    for (const w of [0, 1, 51, 52, 104, 200]) expect(new Date(weekStart(w)).getUTCDay()).toBe(1);
    expect(weekStart(1) - weekStart(0)).toBe(7 * 86400000);
  });
  it('Woche 0 ist ISO-KW 1 des Startjahres (enthält den 4. Januar)', () => {
    const s = new Date(weekStart(0));
    const e = new Date(weekStart(0) + 6 * 86400000);
    const j4 = Date.UTC(START_YEAR, 0, 4);
    expect(weekStart(0) <= j4 && j4 <= e.getTime()).toBe(true);
    expect(s.getUTCDay()).toBe(1);
  });
  it('weekAt ist die Umkehrung von weekStart', () => {
    for (let w = 0; w < 52 * 6; w += 7) expect(weekAt(weekStart(w))).toBe(w);
    expect(weekAt(weekStart(3) + 86400000)).toBeNull(); // kein Montag
  });
  it('Monatsgitter: 4–6 Zeilen à 7 Tage, Monatsgrenzen, jede Spielwoche erscheint in ihrem Monat', () => {
    for (let idx = monthOfWeek(0); idx < monthOfWeek(0) + 60; idx++) {
      const rows = monthRows(idx);
      expect(rows.length).toBeGreaterThanOrEqual(4);
      expect(rows.length).toBeLessThanOrEqual(6);
      for (const r of rows) expect(r.days.length).toBe(7);
      expect(rows.some((r) => r.days.some((d) => d.inMonth))).toBe(true);
    }
    const seen = new Set();
    for (let idx = monthOfWeek(0); idx <= monthOfWeek(52 * 3); idx++) for (const r of monthRows(idx)) if (r.belongs) { expect(seen.has(r.week)).toBe(false); seen.add(r.week); }
    for (let w = 0; w <= 52 * 3 - 3; w++) expect(seen.has(w)).toBe(true);
  });
  it('Beschriftungen', () => {
    expect(monthLabel(2026 * 12 + 2)).toBe('März 2026');
    expect(weekRange(2)).toMatch(/\d+\.–\d+\. |\d+\. \w+\.–\d+\. \w+\./);
  });
});
