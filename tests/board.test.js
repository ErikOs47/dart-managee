import { describe, it, expect } from 'vitest';
import { hitAt, SEGMENTS, R, segmentIndexAt } from '../src/core/board.js';
import { ALL_SPECS, targetPoint, snapPoint, specOfHit, makeSpec } from '../src/core/targets.js';

const polar = (r, deg) => ({ x: r * Math.sin((deg * Math.PI) / 180), y: -r * Math.cos((deg * Math.PI) / 180) });

describe('Dartscheibe: Geometrie', () => {
  it('Bullseye und 25er-Ring', () => {
    expect(hitAt(0, 0)).toMatchObject({ ring: 'bull', score: 50, isDouble: true, label: 'BULL' });
    expect(hitAt(10, 0)).toMatchObject({ ring: 'outer-bull', score: 25, isDouble: false });
    expect(hitAt(R.bull + 0.01, 0).ring).toBe('outer-bull');
    expect(hitAt(R.outerBull + 0.01, 0).ring).toBe('single');
  });

  it('Ringgrenzen: Single innen, Triple, Single außen, Doppel, außerhalb', () => {
    expect(hitAt(0, -50)).toMatchObject({ ring: 'single', area: 'inner', score: 20 });
    expect(hitAt(0, -103)).toMatchObject({ ring: 'triple', score: 60, label: 'T20' });
    expect(hitAt(0, -98)).toMatchObject({ ring: 'single', area: 'inner' });
    expect(hitAt(0, -110)).toMatchObject({ ring: 'single', area: 'outer', score: 20 });
    expect(hitAt(0, -166)).toMatchObject({ ring: 'double', score: 40, label: 'D20', isDouble: true });
    expect(hitAt(0, -169.9).ring).toBe('double');
    expect(hitAt(0, -170.1)).toMatchObject({ ring: 'miss', score: 0, label: 'MISS' });
  });

  it('Segmentreihenfolge: 20 oben, 6 rechts, 3 unten, 11 links', () => {
    expect(hitAt(0, -130).score).toBe(20);
    expect(hitAt(130, 0).score).toBe(6);
    expect(hitAt(0, 130).score).toBe(3);
    expect(hitAt(-130, 0).score).toBe(11);
  });

  it('jedes Segment liegt an seiner Position im Uhrzeigersinn (18° je Segment)', () => {
    SEGMENTS.forEach((n, i) => {
      const p = polar(130, i * 18);
      expect(hitAt(p.x, p.y).segment).toBe(n);
    });
    expect(new Set(SEGMENTS).size).toBe(20);
    expect(SEGMENTS.reduce((a, b) => a + b)).toBe(210);
  });

  it('Reihenfolge der Zahlen im Uhrzeigersinn (unabhängig von der Konstante geprüft)', () => {
    const literal = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
    literal.forEach((n, i) => {
      const p = polar(130, i * 18);
      expect(hitAt(p.x, p.y).segment, `Position ${i}`).toBe(n);
    });
    // Gegenüberliegende Zahlen summieren sich bei der Standardscheibe nie zu Nachbarn: 20↔3, 6↔11, 1↔19
    expect(hitAt(0, 130).segment + hitAt(0, -130).segment).toBe(23);
    expect(hitAt(130, 0).segment + hitAt(-130, 0).segment).toBe(17);
  });

  it('Segmentgrenzen liegen bei ±9° um die Mitte', () => {
    expect(hitAt(...Object.values(polar(130, 8.9))).segment).toBe(20);
    expect(hitAt(...Object.values(polar(130, 9.1))).segment).toBe(1);
    expect(hitAt(...Object.values(polar(130, -8.9))).segment).toBe(20);
    expect(hitAt(...Object.values(polar(130, -9.1))).segment).toBe(5);
    expect(segmentIndexAt(0, -100)).toBe(0);
  });

  it('Nachbarn von 20 sind 1 und 5, von 3 sind 17 und 19', () => {
    const n = (deg) => hitAt(...Object.values(polar(130, deg))).segment;
    expect([n(-18), n(0), n(18)]).toEqual([5, 20, 1]);
    expect([n(162), n(180), n(198)]).toEqual([17, 3, 19]);
  });

  it('ungültige Punkte (NaN) zählen als Fehlwurf', () => {
    expect(hitAt(NaN, 0).score).toBe(0);
  });
});

describe('Zielfelder', () => {
  it('es gibt 62 Felder, Zielpunkt trifft das eigene Feld', () => {
    expect(ALL_SPECS).toHaveLength(62);
    for (const s of ALL_SPECS) {
      const p = targetPoint(s);
      const h = hitAt(p.x, p.y);
      expect(h.score, s.label).toBe(s.score);
      expect(h.isDouble, s.label).toBe(s.isDouble);
    }
  });

  it('Zielpunkte liegen in der Mitte der Ringe', () => {
    expect(targetPoint(makeSpec('T', 20))).toEqual({ x: 0, y: -103 });
    expect(targetPoint(makeSpec('D', 20)).y).toBeCloseTo(-166);
    expect(targetPoint(makeSpec('B'))).toEqual({ x: 0, y: 0 });
  });

  it('Einrasten liefert dasselbe Feld wie angeklickt', () => {
    for (const [x, y] of [[0, -100], [5, -140], [20, -166], [0, 0], [8, 8], [-60, 30]]) {
      const h = hitAt(x, y);
      const p = snapPoint(h);
      expect(hitAt(p.x, p.y).label).toBe(h.label);
    }
    expect(snapPoint(hitAt(0, -200))).toBeNull();
    expect(specOfHit(hitAt(0, -103)).label).toBe('T20');
  });
});
