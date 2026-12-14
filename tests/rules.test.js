import { describe, it, expect } from 'vitest';
import { evaluateDart, isDoubleAttempt } from '../src/core/rules.js';
import { hitAt } from '../src/core/board.js';
import { makeSpec, targetPoint } from '../src/core/targets.js';

const h = (kind, n) => { const p = targetPoint(makeSpec(kind, n)); return hitAt(p.x, p.y); };

describe('Regeln pro Dart (Double-Out)', () => {
  it('normaler Wurf zieht ab', () => {
    expect(evaluateDart(501, h('T', 20))).toMatchObject({ after: 441, bust: false, checkout: false });
  });
  it('unter 0 ist Bust', () => {
    expect(evaluateDart(40, h('T', 20))).toMatchObject({ bust: true, after: 40, reason: 'unter-null' });
  });
  it('Rest 1 ist Bust (nicht beendbar)', () => {
    expect(evaluateDart(21, h('S', 20))).toMatchObject({ bust: true, reason: 'rest-eins' });
    expect(evaluateDart(41, h('S', 20)).bust).toBe(false); // Rest 21 ist noch spielbar
    expect(evaluateDart(3, h('S', 2)).bust).toBe(true);
  });
  it('Rest 0 mit Single oder Triple ist Bust', () => {
    expect(evaluateDart(20, h('S', 20))).toMatchObject({ bust: true, reason: 'kein-doppel' });
    expect(evaluateDart(60, h('T', 20)).bust).toBe(true);
    expect(evaluateDart(25, hitAt(10, 0)).bust).toBe(true); // 25er-Ring ist kein Doppel
  });
  it('Rest 0 mit Doppel oder Bullseye gewinnt das Leg', () => {
    expect(evaluateDart(40, h('D', 20))).toMatchObject({ after: 0, checkout: true, bust: false });
    expect(evaluateDart(50, hitAt(0, 0))).toMatchObject({ after: 0, checkout: true });
    expect(evaluateDart(2, h('D', 1)).checkout).toBe(true);
  });
  it('Fehlwurf ändert nichts', () => {
    expect(evaluateDart(100, hitAt(0, -200))).toMatchObject({ after: 100, bust: false });
  });
  it('Doppelversuch: gerade Reste bis 40 und 50', () => {
    for (const r of [2, 16, 32, 40, 50]) expect(isDoubleAttempt(r), String(r)).toBe(true);
    for (const r of [1, 3, 41, 42, 49, 51, 60, 100]) expect(isDoubleAttempt(r), String(r)).toBe(false);
  });
});
