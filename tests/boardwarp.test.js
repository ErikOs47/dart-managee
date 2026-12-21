import { describe, it, expect } from 'vitest';
import { toDisplay, fromDisplay } from '../src/ui/board-svg.js';
import { hitAt } from '../src/core/board.js';

describe('verzerrte Tipp-Scheibe', () => {
  it('rechnet Darstellung und mm exakt hin und zurück', () => {
    for (const p of [{ x: 0, y: -103 }, { x: 40, y: 150 }, { x: -3, y: 2 }, { x: 120, y: -120 }]) {
      const q = fromDisplay(toDisplay(p));
      expect(q.x).toBeCloseTo(p.x, 9); expect(q.y).toBeCloseTo(p.y, 9);
    }
  });
  it('Ringmitten der Darstellung treffen Triple und Doppel', () => {
    const t = fromDisplay({ x: 0, y: -100 }); const d = fromDisplay({ x: 0, y: -167 });
    expect(hitAt(t.x, t.y).label).toBe('T20');
    expect(hitAt(d.x, d.y).label).toBe('D20');
  });
});
