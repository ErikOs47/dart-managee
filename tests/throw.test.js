import { describe, it, expect } from 'vitest';
import { sigmaFor, throwModel, sampleThrow, pressureMalus, analyzeAim, SIGMA_BEST, SIGMA_WORST } from '../src/core/throw.js';
import { createRng } from '../src/core/rng.js';
import { makeSpec, targetPoint } from '../src/core/targets.js';

const P = (o = {}) => ({ ratings: { scoring: 80, doubles: 70, consistency: 70, mental: 60, stamina: 70, ...o } });
const T20 = targetPoint(makeSpec('T', 20));
const D16 = targetPoint(makeSpec('D', 16));

describe('Zufall', () => {
  it('gleicher Seed → gleiche Folge, Zustand ist fortsetzbar', () => {
    const a = createRng(7), b = createRng(7);
    expect([a.next(), a.next(), a.gauss()]).toEqual([b.next(), b.next(), b.gauss()]);
    const c = createRng(a.state());
    expect(c.next()).toBe(a.next());
  });
  it('Normalverteilung hat Mittel ≈ 0 und Streuung ≈ 1', () => {
    const r = createRng(3); const xs = Array.from({ length: 40000 }, () => r.gauss());
    const mean = xs.reduce((a, b) => a + b) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(sd).toBeGreaterThan(0.98); expect(sd).toBeLessThan(1.02);
  });
});

describe('Wurfmodell', () => {
  it('Streuung fällt streng monoton mit der Fähigkeit, Grenzwerte stimmen', () => {
    expect(sigmaFor(100)).toBeCloseTo(SIGMA_BEST);
    expect(sigmaFor(0)).toBeCloseTo(SIGMA_WORST);
    for (let r = 1; r <= 100; r++) expect(sigmaFor(r)).toBeLessThan(sigmaFor(r - 1));
    expect(sigmaFor(150)).toBe(sigmaFor(100));
  });

  it('Doppelwürfe nutzen die Doppel-Fähigkeit, alle anderen die Scoring-Fähigkeit', () => {
    const p = P({ scoring: 90, doubles: 40 });
    expect(throwModel(p, T20).rating).toBeCloseTo(90);
    expect(throwModel(p, D16).rating).toBeCloseTo(40);
    expect(throwModel(p, { x: 0, y: 0 }).rating).toBeCloseTo(40); // Bullseye = Doppel
  });

  it('Form, Druck und Müdigkeit senken bzw. heben die Fähigkeit', () => {
    const p = P({ scoring: 70, mental: 0 });
    expect(throwModel(p, T20, { form: 5 }).rating).toBeCloseTo(75);
    expect(throwModel(p, T20, { form: -5 }).rating).toBeCloseTo(65);
    expect(throwModel(p, T20, { fatigue: 8 }).rating).toBeCloseTo(62);
    expect(throwModel(p, T20, { pressure: 1 }).rating).toBeCloseTo(70 - 28);
    expect(throwModel(P({ scoring: 70, mental: 100 }), T20, { pressure: 1 }).rating).toBeCloseTo(70 - 28 * 0.15);
    expect(pressureMalus(0, 0)).toBe(0);
  });

  it('Treffer streuen um den Zielpunkt mit der erwarteten Streuung', () => {
    const p = P({ scoring: 60, consistency: 70 });
    const m = throwModel(p, T20);
    const rng = createRng(11); const n = 30000;
    const xs = [], ys = [];
    for (let i = 0; i < n; i++) { const t = sampleThrow(p, T20, {}, rng); xs.push(t.x - T20.x); ys.push(t.y - T20.y); }
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const sd = (a) => Math.sqrt(mean(a.map((v) => v * v)) - mean(a) ** 2);
    // Der lognormale Konstanz-Faktor hebt die Gesamtstreuung um √E[f²] = exp(w²/2)... hier: exp(w²)^(1/2)
    const infl = Math.sqrt(Math.exp(m.wobble ** 2));
    expect(Math.abs(mean(xs))).toBeLessThan(0.1 * m.sigmaX);
    expect(Math.abs(mean(ys))).toBeLessThan(0.1 * m.sigmaY);
    expect(sd(xs) / (m.sigmaX * infl)).toBeGreaterThan(0.95); expect(sd(xs) / (m.sigmaX * infl)).toBeLessThan(1.05);
    expect(sd(ys) / (m.sigmaY * infl)).toBeGreaterThan(0.95); expect(sd(ys) / (m.sigmaY * infl)).toBeLessThan(1.05);
    expect(sd(ys)).toBeGreaterThan(sd(xs)); // vertikal streut mehr
  });

  it('hohe Konstanz = weniger Ausreißer (dicke Ränder)', () => {
    const far = (cons) => {
      const p = P({ scoring: 70, consistency: cons }); const rng = createRng(5); let c = 0;
      for (let i = 0; i < 20000; i++) { const t = sampleThrow(p, T20, {}, rng); if (Math.hypot(t.x - T20.x, t.y - T20.y) > 3.2 * t.model.sigmaX) c++; }
      return c;
    };
    expect(far(20)).toBeGreaterThan(far(95) * 1.5);
  });

  it('bessere Spieler treffen T20 öfter, Druck verschlechtert die Quote', () => {
    const rate = (o, ctx) => { const p = P(o); const rng = createRng(2); let c = 0;
      for (let i = 0; i < 6000; i++) if (sampleThrow(p, T20, ctx, rng).hit.label === 'T20') c++; return c / 6000; };
    expect(rate({ scoring: 90 })).toBeGreaterThan(rate({ scoring: 60 }));
    expect(rate({ scoring: 60 })).toBeGreaterThan(rate({ scoring: 30 }));
    expect(rate({ scoring: 80, mental: 20 }, { pressure: 1 })).toBeLessThan(rate({ scoring: 80, mental: 20 }, { pressure: 0 }) - 0.1);
    // mentale Stärke schützt
    expect(rate({ scoring: 80, mental: 95 }, { pressure: 1 })).toBeGreaterThan(rate({ scoring: 80, mental: 20 }, { pressure: 1 }) + 0.1);
  });

  it('analyzeAim: Wahrscheinlichkeiten summieren sich zu 1, Bust/Checkout passen zur Regel', () => {
    const a = analyzeAim(P(), T20, {}, { remaining: 60 });
    expect(a.outcomes.reduce((s, o) => s + o.p, 0)).toBeCloseTo(1);
    expect(a.pCheckout).toBe(0); // 60 mit T20 ist kein Doppel → nie Checkout
    expect(a.pBust).toBeGreaterThan(0.2); // T20 auf 60 = Bust, Treffer auf S1/S5/S20 usw. → Rest 59/55/40: ok
    const d = analyzeAim(P({ doubles: 80 }), D16, {}, { remaining: 32 });
    expect(d.pCheckout).toBeGreaterThan(0.2);
    expect(analyzeAim(P(), T20, {}, { remaining: 60 })).toEqual(a); // stabile Anzeige (fester Seed)
  });
});
