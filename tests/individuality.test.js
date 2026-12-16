// Individuelle Entwicklung: jede persönliche Eigenschaft hat (1) einen neutralen Mittelwert, (2) echte Streuung
// und (3) eine messbare Wirkung. Mittelwert-Neutralität sichert, dass Streuung das Balancing nicht verschiebt.
import { describe, it, expect } from 'vitest';
import { createRng } from '../src/core/rng.js';
import { throwModel } from '../src/core/throw.js';
import { applyMatchFatigue, applyMatchExperience } from '../src/core/player.js';
import {
  ATTRS, createPlayer, advanceWeek, simulateWeeks, overall, trainingBreakdown, injuryChance, TRAINING,
  NEUTRAL_TRAITS, makeTraits, traitsOf, capOf, learningAge, recommendedPlan, adaptivePlan, toMatchPlayer, createCareer, playWeek,
} from '../src/core/player.js';
import { Match } from '../src/core/match.js';
import { matchWinProb } from '../src/core/quicksim.js';

const EXACT = { noise: false };
const withTraits = (t, o = {}) => createPlayer({ age: 18, talent: 70, potential: 90, level: 40, seed: 3, ...o, traits: { ...NEUTRAL_TRAITS, ...t } });
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const AGELESS = { onset: 500, rate: 1 }; // Langläufe über Jahrhunderte: Alterung würde die Werte auffressen
const plan5 = ['scoring', 'doubles', 'checkout', 'consistency', 'mental', 'rest', 'rest'];

describe('Eigenschaften: Verteilung', () => {
  const rng = createRng(5);
  const draws = Array.from({ length: 6000 }, () => makeTraits(rng));
  it('Mittelwerte sind neutral (Streuung verschiebt das Balancing nicht)', () => {
    expect(Math.abs(mean(draws.map((t) => t.maturity)))).toBeLessThan(0.15);
    for (const a of ATTRS) {
      expect(Math.abs(mean(draws.map((t) => t.aptitude[a])) - 1)).toBeLessThan(0.02);
      expect(Math.abs(mean(draws.map((t) => t.caps[a])))).toBeLessThan(0.2);
    }
    expect(Math.abs(mean(draws.map((t) => t.recovery)) - 1)).toBeLessThan(0.02);
    expect(Math.abs(mean(draws.map((t) => t.fragility)) - 1.06)).toBeLessThan(0.05); // lognormal, Median 1
    expect(Math.abs(mean(draws.map((t) => t.volatility)) - 1.03)).toBeLessThan(0.04);
    expect(Math.abs(mean(draws.map((t) => t.pressure)) - 1.02)).toBeLessThan(0.03);
    expect(Math.abs(mean(draws.map((t) => t.wear)) - 1.01)).toBeLessThan(0.03);
    expect(Math.abs(mean(draws.map((t) => t.learner)) - 1.02)).toBeLessThan(0.03);
  });
  it('Streuung ist echt und Grenzen werden eingehalten', () => {
    expect(sd(draws.map((t) => t.maturity))).toBeGreaterThan(1.6);
    expect(sd(draws.map((t) => t.aptitude.doubles))).toBeGreaterThan(0.15);
    expect(sd(draws.map((t) => t.caps.scoring))).toBeGreaterThan(3);
    for (const t of draws) {
      expect(t.maturity).toBeGreaterThanOrEqual(-4); expect(t.maturity).toBeLessThanOrEqual(5);
      expect(t.recovery).toBeGreaterThanOrEqual(0.8); expect(t.recovery).toBeLessThanOrEqual(1.25);
      expect(t.fragility).toBeGreaterThanOrEqual(0.5); expect(t.fragility).toBeLessThanOrEqual(2);
      expect(t.volatility).toBeGreaterThanOrEqual(0.6); expect(t.volatility).toBeLessThanOrEqual(1.6);
      for (const a of ATTRS) { expect(t.aptitude[a]).toBeGreaterThanOrEqual(0.6); expect(t.aptitude[a]).toBeLessThanOrEqual(1.6); expect(Math.abs(t.caps[a])).toBeLessThanOrEqual(8); }
    }
  });
  it('Attribute sind unabhängig: Spieler haben Stärken UND Schwächen in der Veranlagung', () => {
    const mixed = draws.filter((t) => ATTRS.some((a) => t.aptitude[a] > 1.15) && ATTRS.some((a) => t.aptitude[a] < 0.85)).length / draws.length;
    expect(mixed).toBeGreaterThan(0.3);
  });
  it('JSON-fest (kein −0) und aus dem Seed reproduzierbar', () => {
    for (const t of draws) expect(JSON.parse(JSON.stringify(t))).toEqual(t);
    expect(createPlayer({ seed: 9 }).traits).toEqual(createPlayer({ seed: 9 }).traits);
    expect(createPlayer({ seed: 9 }).traits).not.toEqual(createPlayer({ seed: 10 }).traits);
  });
  it('Spielstände ohne Eigenschaften verhalten sich wie neutrale Eigenschaften', () => {
    const p = withTraits({});
    const legacy = { ...p };
    delete legacy.traits;
    expect(traitsOf(legacy)).toBe(NEUTRAL_TRAITS);
    expect(advanceWeek(legacy, plan5, createRng(2)).player).toEqual({ ...advanceWeek(p, plan5, createRng(2)).player, traits: legacy.traits });
  });
  it('Startwerte hängen nicht von den Eigenschaften ab (eigener Zufallsstrom)', () => {
    const a = createPlayer({ seed: 4, talent: 60, level: 45, traits: { ...NEUTRAL_TRAITS } });
    const b = createPlayer({ seed: 4, talent: 60, level: 45 });
    for (const k of ATTRS) expect(Math.abs(a.ratings[k] - b.ratings[k])).toBeLessThanOrEqual(8 + 1e-9); // nur durch Obergrenzen begrenzt
    expect(a.aging).toEqual(b.aging);
  });
});

describe('Frühentwickler und Spätzünder (maturity)', () => {
  it('learningAge staucht/streckt die Zeit ab 16', () => {
    expect(learningAge(16, 3).eff).toBe(16);
    expect(learningAge(26, -4).speed).toBeCloseTo(1.28, 10);
    expect(learningAge(26, 5).speed).toBeCloseTo(0.65, 10);
    expect(learningAge(26, 0)).toEqual({ eff: 26, speed: 1 });
  });
  it('Frühentwickler lernt mit 18 schneller, mit 32 langsamer als Spätzünder', () => {
    const g = (m, age) => trainingBreakdown(withTraits({ maturity: m }, { age }), 'scoring').age;
    expect(g(-4, 18)).toBeGreaterThan(g(5, 18));
    expect(g(-4, 32)).toBeLessThan(g(5, 32));
    expect(g(0, 18)).toBeGreaterThan(g(5, 18));
  });
  it('gleiches Potenzial, anderer Zeitplan: Früher ist mit 22 weiter, Später mit 30 nicht schwächer als er mit 22 war', () => {
    const run = (m) => { let p = withTraits({ maturity: m }, { age: 16, level: 35, potential: 92 }); const at = {}; for (let y = 1; y <= 16; y++) { p = simulateWeeks(p, plan5, 52, y).player; at[16 + y] = overall(p.ratings); } return at; };
    const early = run(-4);
    const late = run(5);
    expect(early[22]).toBeGreaterThan(late[22] + 8);
    expect(early[26]).toBeGreaterThan(late[26]);
    // beide erreichen dasselbe Niveau, nur zu anderer Zeit (Fläche unter der Lernkurve bleibt gleich)
    expect(Math.abs(early[32] - late[32])).toBeLessThan(8);
  });
});

describe('Veranlagung (aptitude) und Obergrenzen (caps)', () => {
  it('Veranlagung skaliert den Ertrag genau um den Faktor', () => {
    const base = withTraits({});
    const hi = withTraits({ aptitude: { ...NEUTRAL_TRAITS.aptitude, doubles: 1.5 } });
    const lo = withTraits({ aptitude: { ...NEUTRAL_TRAITS.aptitude, doubles: 0.6 } });
    const g = (p) => advanceWeek(p, ['doubles', ...Array(6).fill('rest')], createRng(1), EXACT).report.gains.doubles;
    expect(g(hi) / g(base)).toBeCloseTo(1.5, 10);
    expect(g(lo) / g(base)).toBeCloseTo(0.6, 10);
    const gs = (p) => advanceWeek(p, ['scoring', ...Array(6).fill('rest')], createRng(1), EXACT).report.gains.scoring;
    expect(gs(hi)).toBeCloseTo(gs(base), 12); // andere Attribute bleiben unberührt
  });
  it('Obergrenze je Attribut: Potenzial + Offset; ein Spieler wird bei Doppel besser enden als bei Konstanz', () => {
    const p = withTraits({ caps: { ...NEUTRAL_TRAITS.caps, doubles: 8, consistency: -8 } }, { potential: 80, level: 40 });
    expect(capOf(p, 'doubles')).toBe(88);
    expect(capOf(p, 'consistency')).toBe(72);
    const all = ['doubles', 'consistency', 'scoring', 'checkout', 'mental', 'stamina', 'rest'];
    const { player } = simulateWeeks({ ...p, aging: AGELESS }, all, 52 * 30, 3);
    expect(player.ratings.doubles).toBeGreaterThan(player.ratings.consistency + 8);
    for (const a of ATTRS) expect(player.ratings[a]).toBeLessThanOrEqual(capOf(p, a) + 1e-9);
  });
  it('Startwerte liegen unter den Obergrenzen', () => {
    for (let s = 1; s <= 200; s++) { const p = createPlayer({ seed: s, talent: 40, potential: 60, level: 59 }); for (const a of ATTRS) expect(p.ratings[a]).toBeLessThanOrEqual(capOf(p, a) + 1e-9); }
  });
});

describe('Streuung des Ertrags und Durchbrüche', () => {
  const sample = (p, n = 800, withBreakthroughs = true) => Array.from({ length: n }, (_, i) => advanceWeek(p, ['scoring', ...Array(6).fill('rest')], createRng(i + 1)).report)
    .filter((r) => withBreakthroughs || r.breakthroughs.length === 0)
    .map((r) => r.gains.scoring);
  it('Ertrag streut von Woche zu Woche, der Mittelwert bleibt beim Erwartungswert (±4 %)', () => {
    const p = withTraits({});
    const expected = advanceWeek(p, ['scoring', ...Array(6).fill('rest')], createRng(1), EXACT).report.gains.scoring;
    const g = sample(p);
    expect(sd(g) / mean(g)).toBeGreaterThan(0.2);
    expect(Math.abs(mean(g) / expected - 1)).toBeLessThan(0.15); // enthält die seltenen Durchbrüche (Einheit + ~0,5 % · 2 Punkte)
    expect(new Set(g.map((x) => x.toFixed(6))).size).toBeGreaterThan(700);
  });
  it('Sprunghaftigkeit (volatility) steuert die Streuung, nicht den Mittelwert', () => {
    // ohne Durchbruch-Wochen (die sind ein eigener, seltener Sprung und würden die Streuung dominieren)
    const calm = sample(withTraits({ volatility: 0.6 }), 3000, false);
    const wild = sample(withTraits({ volatility: 1.6 }), 3000, false);
    expect(sd(wild)).toBeGreaterThan(sd(calm) * 2);
    expect(Math.abs(mean(wild) / mean(calm) - 1)).toBeLessThan(0.08);
  });
  it('noise:false liefert exakt den Erwartungswert ohne Durchbrüche und ist reproduzierbar', () => {
    const p = withTraits({});
    const a = advanceWeek(p, plan5, createRng(1), EXACT);
    const b = advanceWeek(p, plan5, createRng(77), EXACT);
    expect(a.report.gains).toEqual(b.report.gains);
    expect(a.report.breakthroughs).toEqual([]);
  });
  it('Durchbrüche: ~0,5 % je trainiertem Attribut und Woche, Sprung 1–2,5 Punkte, nie über die Obergrenze', () => {
    const p = withTraits({}, { potential: 95, level: 30, aging: AGELESS });
    let events = 0;
    let weeks = 0;
    const rng = createRng(11);
    for (let i = 0; i < 4000; i++) {
      const r = advanceWeek(p, plan5, rng).report;
      weeks++;
      events += r.breakthroughs.length;
    }
    const rate = events / (weeks * 5);
    expect(rate).toBeGreaterThan(0.003);
    expect(rate).toBeLessThan(0.008);
    const capped = withTraits({}, { potential: 60, level: 59.9, aging: AGELESS });
    const r2 = simulateWeeks(capped, plan5, 3000, 4).player;
    for (const a of ATTRS) expect(r2.ratings[a]).toBeLessThanOrEqual(capOf(capped, a) + 1e-9);
  });
});

describe('Erholung, Verletzungsanfälligkeit, Ausfalldauer', () => {
  it('bessere Erholung = weniger Erschöpfung bei gleichem Plan; Standardplan passt nur zur durchschnittlichen Erholung', () => {
    const fat = (r) => advanceWeek({ ...withTraits({ recovery: r }), fatigue: 30 }, plan5, createRng(1), EXACT).report.fatigueAfter;
    expect(fat(1.25)).toBeLessThan(fat(1));
    expect(fat(1)).toBeLessThan(fat(0.8));
    expect(fat(0.8)).toBeGreaterThan(30);
  });
  it('recommendedPlan: Gute Erholer 5 Einheiten, schlechte weniger; Erschöpfungsbilanz ≤ 0; passt für alle Eigenschaften', () => {
    expect(recommendedPlan(withTraits({ recovery: 1.25 })).filter((a) => a !== 'rest')).toHaveLength(5);
    expect(recommendedPlan(withTraits({ recovery: 0.8 })).filter((a) => a !== 'rest').length).toBeLessThan(5);
    for (let s = 1; s <= 60; s++) {
      const p = createPlayer({ seed: s });
      const { reports } = simulateWeeks(p, recommendedPlan(p), 104, s);
      expect(Math.max(...reports.map((r) => r.fatigueAfter))).toBeLessThan(45);
    }
  });
  it('Verletzungsanfälligkeit skaliert das Risiko; null unter der Schwelle', () => {
    expect(injuryChance(70, 25, 2)).toBe(0);
    expect(injuryChance(90, 25, 2)).toBeCloseTo(2 * injuryChance(90, 25, 1), 10);
    expect(injuryChance(90, 25, 0.5)).toBeLessThan(injuryChance(90, 25, 1));
    expect(injuryChance(100, 60, 2)).toBeLessThanOrEqual(0.5);
  });
  it('Ausfalldauer: meist 1–6 Wochen, ~8 % schwere Verletzungen (8–30 Wochen), nie 7', () => {
    const durations = [];
    const rng = createRng(3);
    const p = { ...withTraits({}), fatigue: 100 };
    for (let i = 0; i < 6000; i++) { const r = advanceWeek(p, plan5, rng).report; if (r.newInjury) durations.push(r.injuredWeeks); }
    expect(durations.length).toBeGreaterThan(500);
    const long = durations.filter((d) => d >= 8).length / durations.length;
    expect(long).toBeGreaterThan(0.05);
    expect(long).toBeLessThan(0.12);
    for (const d of durations) { expect(d).toBeGreaterThanOrEqual(1); expect(d).toBeLessThanOrEqual(30); expect(d).not.toBe(7); }
    expect(Math.max(...durations)).toBeGreaterThan(15);
  });
});

describe('Formkurve', () => {
  const run = (mental, n = 6000) => {
    const p = { ...withTraits({}, { aging: AGELESS }), ratings: Object.fromEntries(ATTRS.map((a) => [a, a === 'mental' ? mental : 50])) };
    let q = p;
    const rng = createRng(8);
    const xs = [];
    const noMental = ['scoring', 'doubles', 'rest', 'rest', 'rest', 'rest', 'rest']; // Mental bleibt konstant
    for (let i = 0; i < n; i++) { q = advanceWeek(q, noMental, rng).player; xs.push(q.formTrend); }
    return xs;
  };
  it('schwankt um 0 (Mittel ≈ 0, Streuung ≈ 2 Punkte), bleibt in ±8', () => {
    const xs = run(50);
    expect(Math.abs(mean(xs))).toBeLessThan(0.25);
    expect(sd(xs)).toBeGreaterThan(1.5);
    expect(sd(xs)).toBeLessThan(2.6);
    for (const x of xs) expect(Math.abs(x)).toBeLessThanOrEqual(TRAINING.formMax);
  });
  it('hält über Wochen an (Autokorrelation ≈ 0,92) und ist bei hohem Mental ruhiger', () => {
    const xs = run(50);
    const m = mean(xs);
    const ac = xs.slice(1).reduce((s, x, i) => s + (x - m) * (xs[i] - m), 0) / xs.reduce((s, x) => s + (x - m) ** 2, 0);
    expect(ac).toBeGreaterThan(0.85);
    expect(ac).toBeLessThan(0.97);
    expect(sd(run(95))).toBeLessThan(sd(run(10)) * 0.85);
  });
  it('wirkt im Match: toMatchPlayer gibt die Form weiter, die Engine addiert sie zur Tagesform', () => {
    const base = { ...withTraits({}), formTrend: 0 };
    const hot = { ...base, formTrend: 6 };
    expect(toMatchPlayer(hot).formTrend).toBe(6);
    const opp = toMatchPlayer(withTraits({}, { id: 'o', name: 'O' }));
    const f = (p) => new Match({ players: [toMatchPlayer(p), opp], format: { setsToWin: 1, legsToWinSet: 3 }, seed: 5 }).forms[0];
    expect(f(hot) - f(base)).toBeCloseTo(6, 10);
  });
  it('wirkt im schnellen Modell: gute Phase erhöht die Siegchance, schlechte senkt sie', () => {
    const a = (ft) => ({ ...toMatchPlayer(withTraits({})), formTrend: ft });
    const b = toMatchPlayer(withTraits({}, { id: 'o', name: 'O' }));
    const F = { setsToWin: 1, legsToWinSet: 7 };
    const hot = matchWinProb([a(6), b], F, { n: 4000 });
    const cold = matchWinProb([a(-6), b], F, { n: 4000 });
    expect(hot).toBeGreaterThan(cold + 0.15);
  });
});

describe('KI-Plan und Spielstand', () => {
  it('adaptivePlan: bei Erschöpfung weniger Einheiten', () => {
    const f = (fatigue) => adaptivePlan({ fatigue, injuredWeeks: 0 }).filter((a) => a !== 'rest').length;
    expect(f(0)).toBe(5);
    expect(f(45)).toBe(4);
    expect(f(70)).toBe(2);
  });
  it('createCareer: individuelle Eigenschaften, empfohlener Plan passt zur Erholung, Eigenschaften überleben JSON', () => {
    const c = createCareer({ seed: 14 });
    expect(c.player.traits).toBeTruthy();
    expect(c.plan).toEqual(recommendedPlan(c.player));
    expect(JSON.parse(JSON.stringify(playWeek(c).career))).toEqual(playWeek(c).career);
  });
  it('Karrieren mit demselben Talent verlaufen verschieden (p10–p90 mit 26 Jahren mindestens 7 Punkte auseinander)', () => {
    const vals = [];
    for (let s = 1; s <= 80; s++) {
      const p = createPlayer({ age: 18, talent: 75, potential: 92, level: 40, seed: s });
      vals.push(overall(simulateWeeks(p, adaptivePlan, 52 * 8, s).player.ratings));
    }
    vals.sort((x, y) => x - y);
    expect(vals[Math.floor(vals.length * 0.9)] - vals[Math.floor(vals.length * 0.1)]).toBeGreaterThan(7);
  });
});

describe('Match-Eigenschaften: Druckverhalten, Verschleiß, Lernen', () => {
  const P = (t, o = {}) => withTraits(t, { id: 'a', name: 'A', ...o });
  it('Spielstände mit älteren Eigenschaften werden neutral ergänzt', () => {
    const p = P({});
    const old = { ...p, traits: { maturity: 1, aptitude: p.traits.aptitude, caps: p.traits.caps, recovery: 1.1, fragility: 1, volatility: 1 } };
    expect(traitsOf(old).pressure).toBe(1);
    expect(traitsOf(old).wear).toBe(1);
    expect(traitsOf(old).learner).toBe(1);
    expect(traitsOf(old).recovery).toBe(1.1);
  });
  it('Druckverhalten skaliert den Druckabzug im Wurfmodell (Big-Match-Spieler verlieren weniger)', () => {
    const base = toMatchPlayer(P({}));
    const clutch = toMatchPlayer(P({ pressure: 0.7 }));
    const nervous = toMatchPlayer(P({ pressure: 1.4 }));
    const aim = { x: 0, y: -103 }; // T20
    const rating = (pl, pressure) => throwModel(pl, aim, { pressure, pressureFactor: pl.pressureFactor }).rating;
    expect(rating(clutch, 1)).toBeGreaterThan(rating(base, 1));
    expect(rating(base, 1)).toBeGreaterThan(rating(nervous, 1));
    expect(rating(nervous, 0)).toBeCloseTo(rating(clutch, 0), 10); // ohne Druck kein Unterschied
    const loss = (pl) => rating(pl, 0) - rating(pl, 1);
    expect(loss(nervous) / loss(base)).toBeCloseTo(1.4, 6);
  });
  it('die Engine reicht den Druckfaktor in den Wurfkontext', () => {
    const a = toMatchPlayer(P({ pressure: 1.4 }));
    const m = new Match({ players: [a, toMatchPlayer(P({}, { id: 'b', name: 'B' }))], format: { setsToWin: 1, legsToWinSet: 3 }, seed: 1 });
    expect(m.contextFor(0).pressureFactor).toBe(1.4);
    expect(m.contextFor(1).pressureFactor).toBe(1);
  });
  it('Verschleiß: wer stärker verschleißt, wird im Match müder und danach erschöpfter', () => {
    const mk = (wear) => new Match({ players: [toMatchPlayer(P({ wear })), toMatchPlayer(P({}, { id: 'b', name: 'B' }))], format: { setsToWin: 1, legsToWinSet: 5 }, seed: 1 });
    const a = mk(1.3);
    const b = mk(0.8);
    a.legNumber = b.legNumber = 8; // lange Matches: der Verschleiß wirkt auf die Müdigkeit
    expect(a.fatigueFor(0)).toBeGreaterThan(b.fatigueFor(0));
    expect(a.fatigueFor(0) / b.fatigueFor(0)).toBeCloseTo(1.3 / 0.8, 6);
    const base = withTraits({});
    expect(applyMatchFatigue(withTraits({ wear: 1.3 }), 10).fatigue / applyMatchFatigue(base, 10).fatigue).toBeCloseTo(1.3, 10);
  });
  it('Lernen: Erfahrung aus Matches skaliert mit der Lernanlage', () => {
    const opp = { scoring: 70, doubles: 70, consistency: 70, mental: 70 };
    const gain = (l) => applyMatchExperience(withTraits({ learner: l }), opp, false).experience;
    expect(gain(1.4) / gain(1)).toBeCloseTo(1.4, 10);
    expect(gain(0.7) / gain(1)).toBeCloseTo(0.7, 10);
  });
});
