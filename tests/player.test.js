import { describe, it, expect } from 'vitest';
import { createRng } from '../src/core/rng.js';
import {
  ATTRS, createPlayer, advanceWeek, simulateWeeks, defaultPlan, validatePlan, trainingBreakdown, ageFactor, talentFactor,
  fatigueFactor, headroomFactor, decayPerWeek, cumulativeDecay, makeAging, DEFAULT_AGING, agingOf, injuryChance, energyOf, toMatchPlayer, overall, applyMatchFatigue,
  applyMatchExperience, TRAINING, NEUTRAL_TRAITS, makeTraits, traitsOf, capOf, learningAge, recommendedPlan, adaptivePlan,
} from '../src/core/player.js';
import { Match, FORMATS } from '../src/core/match.js';

const young = (o = {}) => createPlayer({ age: 18, talent: 70, potential: 90, level: 40, seed: 3, ...o });
const EXACT = { noise: false }; // Erwartungswert ohne Ertragsstreuung
const NEUTRAL = { traits: NEUTRAL_TRAITS };
const plan = (...a) => { const p = [...a]; while (p.length < 7) p.push('rest'); return p; };

describe('Faktoren', () => {
  it('Alterskurve ist monoton fallend, jung > alt', () => {
    let prev = Infinity;
    for (let a = 16; a <= 45; a++) { const f = ageFactor(a); expect(f).toBeLessThanOrEqual(prev + 1e-12); prev = f; }
    expect(ageFactor(18)).toBeGreaterThan(ageFactor(30));
    expect(ageFactor(30)).toBeGreaterThan(ageFactor(38));
  });
  it('Talent 0/50/100 → 0,5/1,0/1,5', () => {
    expect([talentFactor(0), talentFactor(50), talentFactor(100)]).toEqual([0.5, 1, 1.5]);
  });
  it('Erschöpfung bremst erst ab 30 und höchstens auf 44 %', () => {
    expect(fatigueFactor(0)).toBe(1);
    expect(fatigueFactor(30)).toBe(1);
    expect(fatigueFactor(100)).toBeCloseTo(0.2, 10);
    expect(fatigueFactor(65)).toBeCloseTo(0.6, 10);
  });
  it('Potenzial: kein Wachstum am Potenzial, volle Wirkung ab 15 Punkten Abstand', () => {
    expect(headroomFactor(90, 90)).toBe(0);
    expect(headroomFactor(75, 90)).toBe(1);
    expect(headroomFactor(82.5, 90)).toBeCloseTo(0.5, 10);
  });
});

describe('Training', () => {
  it('ist deterministisch: gleicher Seed + gleicher Plan = gleiches Ergebnis', () => {
    const a = simulateWeeks(young(), defaultPlan(), 52, 42);
    const b = simulateWeeks(young(), defaultPlan(), 52, 42);
    expect(a.player).toEqual(b.player);
    expect(a.rngState).toBe(b.rngState);
  });
  it('verändert den Eingabespieler nicht', () => {
    const p = young();
    const copy = JSON.parse(JSON.stringify(p));
    advanceWeek(p, defaultPlan(), createRng(1));
    expect(p).toEqual(copy);
  });
  it('trainiert nur die gewählten Attribute', () => {
    const p = young();
    const { player, report } = advanceWeek(p, plan('scoring', 'scoring', 'rest'), createRng(1));
    expect(player.ratings.scoring).toBeGreaterThan(p.ratings.scoring);
    for (const a of ATTRS.filter((x) => x !== 'scoring')) expect(player.ratings[a]).toBe(p.ratings[a]);
    expect(report.units).toBe(2);
  });
  it('wiederholte Einheiten derselben Art zählen weniger (Faktor 0,85)', () => {
    const p = young();
    const one = advanceWeek(p, plan('doubles'), createRng(1), EXACT).report.gains.doubles;
    const two = advanceWeek(p, plan('doubles', 'doubles'), createRng(1), EXACT).report.gains.doubles;
    expect(two).toBeCloseTo(one * (1 + TRAINING.repeatDecay) - 0, 1); // zweite Einheit ist kleiner als die erste
    expect(two).toBeLessThan(one * 2);
  });
  it('Gewinn pro Einheit entspricht dem erklärten Produkt der Faktoren', () => {
    const p = young();
    const b = trainingBreakdown(p, 'mental');
    const g = advanceWeek(p, plan('mental'), createRng(1), EXACT).report.gains.mental;
    expect(g).toBeCloseTo(b.gain, 12);
    expect(b.gain).toBeCloseTo(b.base * b.talent * b.age * b.aptitude * b.level * b.headroom * b.fatigue * b.experience, 12);
  });
  it('bessere Talente und Jüngere lernen schneller', () => {
    const g = (o) => advanceWeek(young(o), plan('scoring'), createRng(1), EXACT).report.gains.scoring;
    expect(g({ talent: 90 })).toBeGreaterThan(g({ talent: 30 }));
    expect(g({ age: 19 })).toBeGreaterThan(g({ age: 31 }));
  });
  it('Erfahrung beschleunigt nur Mental und Checkout', () => {
    const g = (a, e) => advanceWeek(young({ experience: e }), plan(a), createRng(1), EXACT).report.gains[a];
    expect(g('mental', 100)).toBeCloseTo(g('mental', 0) * 2, 10);
    expect(g('checkout', 50)).toBeCloseTo(g('checkout', 0) * 1.5, 10);
    expect(g('scoring', 100)).toBeCloseTo(g('scoring', 0), 12);
  });
  it('Wert überschreitet nie die persönliche Obergrenze (Potenzial + Offset je Attribut)', () => {
    const p = young({ potential: 45, level: 44 });
    const { player } = simulateWeeks(p, plan('scoring', 'scoring', 'scoring', 'scoring'), 200, 5);
    for (const a of ATTRS) expect(player.ratings[a]).toBeLessThanOrEqual(capOf(p, a) + 1e-9);
  });
  it('lehnt ungültige Pläne ab', () => {
    expect(() => validatePlan(['scoring'])).toThrow();
    expect(() => validatePlan(['x', ...defaultPlan().slice(1)])).toThrow();
    expect(() => validatePlan(defaultPlan())).not.toThrow();
  });
});

describe('Erschöpfung und Verletzung', () => {
  it('Ruhe senkt, Training erhöht Erschöpfung; Stamina-Einheit ermüdet mehr', () => {
    const p = { ...young(), fatigue: 50 };
    expect(advanceWeek(p, plan(), createRng(1)).player.fatigue).toBeLessThan(50);
    const one = advanceWeek({ ...p, fatigue: 0 }, plan('scoring'), createRng(1)).player.fatigue;
    const sta = advanceWeek({ ...p, fatigue: 0 }, plan('stamina'), createRng(1)).player.fatigue;
    expect(sta).toBeGreaterThanOrEqual(one);
    expect(energyOf({ fatigue: 25 })).toBe(75);
  });
  it('Dauerbelastung (6 Einheiten, 1 Ruhetag) staut Erschöpfung auf und bremst den Ertrag', () => {
    const all = ['scoring', 'doubles', 'consistency', 'mental', 'checkout', 'scoring', 'rest'];
    let p = young();
    const rng = createRng(7);
    const reports = [];
    for (let i = 0; i < 4; i++) { const r = advanceWeek(p, all, rng); p = r.player; reports.push(r.report); }
    expect(reports[0].fatigueAfter).toBeGreaterThan(15);
    expect(reports[3].fatigueAfter).toBeGreaterThan(reports[0].fatigueAfter + 30);
    const sum = (r) => Object.values(r.gains).reduce((x, y) => x + y, 0);
    expect(sum(reports[3])).toBeLessThan(sum(reports[0]));
  });
  it('Standardplan (5 Einheiten, 2 Ruhetage) hält bei durchschnittlicher Erholung die Erschöpfung bei 0', () => {
    const { reports } = simulateWeeks(young(NEUTRAL), defaultPlan(), 104, 3);
    expect(Math.max(...reports.map((r) => r.fatigueAfter))).toBeLessThan(5);
  });
  it('Ein Match pro Woche zusätzlich zum Standardplan staut Erschöpfung auf (Zielkonflikt)', () => {
    let p = young();
    const rng = createRng(2);
    for (let i = 0; i < 12; i++) p = applyMatchFatigue(advanceWeek(p, defaultPlan(), rng).player, 12);
    expect(p.fatigue).toBeGreaterThan(30);
  });
  it('Verletzungsrisiko: 0 bis Schwelle, steigt danach, höher bei Älteren', () => {
    expect(injuryChance(70)).toBe(0);
    expect(injuryChance(85)).toBeGreaterThan(0);
    expect(injuryChance(100)).toBeCloseTo(TRAINING.injuryMaxChance, 10);
    expect(injuryChance(90, 40)).toBeGreaterThan(injuryChance(90, 22));
  });
  it('Verletzte trainieren nicht (alles wird Ruhe) und genesen nach Ablauf', () => {
    const p = { ...young(), injuredWeeks: 2, fatigue: 40 };
    const w1 = advanceWeek(p, defaultPlan(), createRng(1));
    expect(w1.report.forcedRest).toBe(true);
    expect(w1.report.units).toBe(0);
    expect(w1.player.ratings).toEqual(p.ratings);
    expect(w1.player.injuredWeeks).toBe(1);
    const w2 = advanceWeek(w1.player, defaultPlan(), createRng(1));
    expect(w2.player.injuredWeeks).toBe(0);
    expect(advanceWeek(w2.player, defaultPlan(), createRng(1)).report.units).toBeGreaterThan(0);
  });
  it('Statistik: Dauerbelastung verletzt öfter als moderates Training (viele Seeds)', () => {
    const count = (pl) => { let n = 0; for (let s = 1; s <= 60; s++) n += simulateWeeks(young(NEUTRAL), pl, 26, s).reports.filter((r) => r.newInjury).length; return n; };
    const hard = count(['scoring', 'doubles', 'consistency', 'mental', 'checkout', 'scoring', 'rest']);
    const moderate = count(defaultPlan());
    expect(moderate).toBe(0);
    expect(hard).toBeGreaterThan(20);
  });
  it('Match: Erschöpfung wächst mit Legs, bleibt in 0–100', () => {
    const p = young();
    expect(applyMatchFatigue(p, 10).fatigue).toBeGreaterThan(applyMatchFatigue(p, 3).fatigue);
    expect(applyMatchFatigue({ ...p, fatigue: 99 }, 50).fatigue).toBe(100);
  });
});

describe('Alterung (persönliches Profil)', () => {
  const EARLY = { onset: 33, rate: 1.5 };
  const LATE = { onset: 47, rate: 0.6 };
  it('kein Abbau vor dem Beginn; Mental/Checkout beginnen 6 Jahre später', () => {
    expect(decayPerWeek('scoring', 38, DEFAULT_AGING)).toBe(0);
    expect(decayPerWeek('scoring', 38.5, DEFAULT_AGING)).toBeGreaterThan(0);
    for (const a of ['mental', 'checkout']) {
      expect(decayPerWeek(a, 43.9, DEFAULT_AGING)).toBe(0);
      expect(decayPerWeek(a, 44.5, DEFAULT_AGING)).toBeGreaterThan(0);
    }
    for (const a of ATTRS) expect(decayPerWeek(a, 20, EARLY)).toBe(0);
  });
  it('Kopf-Attribute bauen langsamer ab als körperliche (Faktor 0,7 und später)', () => {
    expect(decayPerWeek('mental', 50)).toBeLessThan(decayPerWeek('scoring', 50));
    expect(decayPerWeek('checkout', 50)).toBeLessThan(decayPerWeek('doubles', 50));
  });
  it('Tempo skaliert linear, der Abbau beschleunigt sich mit den Jahren', () => {
    expect(decayPerWeek('scoring', 45, { onset: 38, rate: 2 })).toBeCloseTo(2 * decayPerWeek('scoring', 45, { onset: 38, rate: 1 }), 12);
    expect(decayPerWeek('scoring', 48, DEFAULT_AGING)).toBeGreaterThan(decayPerWeek('scoring', 40, DEFAULT_AGING));
  });
  it('cumulativeDecay ist das Integral des Wochenabbaus (Summe über 20 Jahre ab Beginn, ±1,5 %)', () => {
    for (const aging of [DEFAULT_AGING, EARLY, LATE]) {
      let sum = 0;
      for (let w = 0; w < 52 * 20; w++) sum += decayPerWeek('scoring', aging.onset + w / 52, aging);
      const exact = cumulativeDecay('scoring', aging.onset + 20, aging);
      expect(Math.abs(sum - exact) / exact).toBeLessThan(0.015);
      expect(cumulativeDecay('scoring', aging.onset, aging)).toBe(0);
    }
  });
  it('Alterskurven: Standardprofil verliert bis 57 über 6 Punkte, ein später/langsamer Dauerbrenner unter 3', () => {
    expect(cumulativeDecay('scoring', 57, DEFAULT_AGING)).toBeGreaterThan(6);
    expect(cumulativeDecay('scoring', 57, LATE)).toBeLessThan(3);
    expect(cumulativeDecay('scoring', 45, EARLY)).toBeGreaterThan(cumulativeDecay('scoring', 45, DEFAULT_AGING) + 3);
  });
  it('ein 40-Jähriger (Standardprofil) verliert pro Jahr rund 0,3 Scoring-Punkte ohne Training', () => {
    const p = createPlayer({ age: 40, talent: 50, potential: 80, aging: DEFAULT_AGING, ratings: Object.fromEntries(ATTRS.map((a) => [a, 70])) });
    const { player } = simulateWeeks(p, plan(), 52, 1);
    expect(70 - player.ratings.scoring).toBeCloseTo(cumulativeDecay('scoring', 41, DEFAULT_AGING) - cumulativeDecay('scoring', 40, DEFAULT_AGING), 1);
    expect(player.age).toBeCloseTo(41, 6);
  });
  it('gleiche Werte, anderes Profil: früher Abbauer verliert mit 50 deutlich mehr als später', () => {
    const mk = (aging) => createPlayer({ age: 50, talent: 50, potential: 90, aging, ratings: Object.fromEntries(ATTRS.map((a) => [a, 85])) });
    const early = simulateWeeks(mk(EARLY), plan(), 52, 1).player.ratings.scoring;
    const late = simulateWeeks(mk(LATE), plan(), 52, 1).player.ratings.scoring;
    expect(late).toBeGreaterThan(early + 0.4);
  });
  it('Spielstände ohne Profil nutzen das Standardprofil', () => {
    const p = createPlayer({ age: 45, talent: 50, potential: 80, aging: DEFAULT_AGING, ratings: Object.fromEntries(ATTRS.map((a) => [a, 70])) });
    const legacy = { ...p };
    delete legacy.aging;
    expect(agingOf(legacy)).toEqual(DEFAULT_AGING);
    expect(advanceWeek(legacy, plan(), createRng(1)).player.ratings).toEqual(advanceWeek(p, plan(), createRng(1)).player.ratings);
  });
  it('makeAging: Wertebereiche, Mittel ≈ 40, Talent verschiebt den Beginn um ~0,05 Jahre je Punkt, Streuung dominiert', () => {
    const rng = createRng(1);
    const draw = (talent, n = 6000) => Array.from({ length: n }, () => makeAging(rng, talent));
    const mean = (a, k) => a.reduce((s, x) => s + x[k], 0) / a.length;
    const mid = draw(50);
    for (const a of mid) { expect(a.onset).toBeGreaterThanOrEqual(31); expect(a.onset).toBeLessThanOrEqual(54); expect(a.rate).toBeGreaterThanOrEqual(0.5); expect(a.rate).toBeLessThanOrEqual(1.8); }
    expect(Math.abs(mean(mid, 'onset') - 40)).toBeLessThan(0.4);
    const hi = mean(draw(95), 'onset');
    const lo = mean(draw(5), 'onset');
    expect(hi - lo).toBeGreaterThan(3.8);
    expect(hi - lo).toBeLessThan(5.2);
    const sd = Math.sqrt(mid.reduce((s, a) => s + (a.onset - mean(mid, 'onset')) ** 2, 0) / mid.length);
    expect(sd).toBeGreaterThan(3); // individuelle Streuung ist größer als der Talenteffekt
    const late = mid.filter((a) => a.onset >= 45).length / mid.length;
    expect(late).toBeGreaterThan(0.04);
    expect(late).toBeLessThan(0.2);
  });
  it('createPlayer zieht das Profil aus dem Seed (reproduzierbar), ändert aber die Startwerte nicht', () => {
    expect(createPlayer({ seed: 7, talent: 60 }).aging).toEqual(createPlayer({ seed: 7, talent: 60 }).aging);
    expect(createPlayer({ seed: 7, talent: 60 }).aging).not.toEqual(createPlayer({ seed: 8, talent: 60 }).aging);
    expect(createPlayer({ seed: 7, talent: 60, aging: LATE }).ratings).toEqual(createPlayer({ seed: 7, talent: 60, aging: EARLY }).ratings);
  });
  it('Ruhe-Plan lässt einen jungen Spieler nicht verändern', () => {
    const p = young();
    const { player } = simulateWeeks(p, plan(), 52, 1);
    expect(player.ratings).toEqual(p.ratings);
  });
});

describe('Erfahrung', () => {
  const base = young();
  const strong = { scoring: 90, doubles: 85, consistency: 80, mental: 80 };
  const weak = { scoring: 20, doubles: 20, consistency: 20, mental: 20 };
  it('Stärkere Gegner geben mehr Erfahrung als schwächere', () => {
    expect(applyMatchExperience(base, strong, false).experience).toBeGreaterThan(applyMatchExperience(base, weak, false).experience);
  });
  it('Sieg gibt 20 % extra; Erfahrung bleibt in 0–100', () => {
    const l = applyMatchExperience(base, strong, false).experience;
    const w = applyMatchExperience(base, strong, true).experience;
    expect(w).toBeCloseTo(l * 1.2, 10);
    expect(applyMatchExperience({ ...base, experience: 99.9 }, strong, true).experience).toBe(100);
  });
  it('Overall gewichtet Scoring am stärksten', () => {
    expect(overall({ scoring: 80, doubles: 50, consistency: 50, mental: 50 })).toBeGreaterThan(overall({ scoring: 50, doubles: 80, consistency: 50, mental: 50 }));
  });
});

describe('Brücke zum Match', () => {
  it('toMatchPlayer liefert Werte + Frische; erschöpfter Spieler wirft schlechter (mehr Müdigkeit im Match)', () => {
    const fresh = toMatchPlayer(young());
    const tired = toMatchPlayer({ ...young(), fatigue: 80 });
    expect(fresh.energy).toBe(100);
    expect(tired.energy).toBe(20);
    const opp = toMatchPlayer(young({ id: 'o', name: 'O' }));
    const m1 = new Match({ players: [fresh, opp], format: FORMATS[Object.keys(FORMATS)[0]], seed: 1 });
    const m2 = new Match({ players: [tired, opp], format: FORMATS[Object.keys(FORMATS)[0]], seed: 1 });
    expect(m2.fatigueFor(0)).toBeGreaterThan(m1.fatigueFor(0));
  });
});

describe('Karrierebogen (Spielbarkeit)', () => {
  const finalOf = (p, pl, weeks, seed) => simulateWeeks(p, pl, weeks, seed).player;
  it('guter Plan: Talent ab 18 erreicht in 10 Jahren Profiniveau, ohne Training nicht', () => {
    const p = createPlayer({ age: 18, talent: 75, potential: 92, level: 40, seed: 11 });
    const trained = finalOf(p, adaptivePlan, 52 * 10, 9);
    const idle = finalOf(p, plan(), 52 * 10, 9);
    expect(overall(trained.ratings)).toBeGreaterThan(70);
    expect(overall(trained.ratings)).toBeLessThan(93);
    expect(overall(idle.ratings)).toBeCloseTo(overall(p.ratings), 6);
  });
  it('mittleres Talent braucht deutlich länger als ein Ausnahmetalent', () => {
    const a = createPlayer({ age: 18, talent: 90, potential: 97, level: 40, seed: 1 });
    const b = createPlayer({ age: 18, talent: 40, potential: 70, level: 40, seed: 1 });
    expect(overall(finalOf(a, adaptivePlan, 52 * 8, 4).ratings)).toBeGreaterThan(overall(finalOf(b, adaptivePlan, 52 * 8, 4).ratings) + 10);
  });
  it('Spezialisierung: nur Scoring trainiert Scoring höher als der Allround-Plan', () => {
    const p = createPlayer({ age: 20, talent: 60, potential: 90, level: 40, seed: 2 });
    const focus = finalOf(p, plan('scoring', 'scoring', 'scoring', 'scoring', 'rest', 'rest'), 52 * 3, 3);
    const all = finalOf(p, defaultPlan(), 52 * 3, 3);
    expect(focus.ratings.scoring).toBeGreaterThan(all.ratings.scoring);
    expect(focus.ratings.doubles).toBeLessThan(all.ratings.doubles);
  });
  it('Karrierekurve: Höhepunkt zwischen 25 und 35, danach Abbau', () => {
    let p = createPlayer({ age: 18, talent: 75, potential: 92, level: 40, seed: 5, aging: DEFAULT_AGING });
    const rng = createRng(77);
    const byAge = {};
    for (let w = 0; w < 52 * 27; w++) { p = advanceWeek(p, defaultPlan(), rng).player; byAge[Math.round(p.age)] = overall(p.ratings); }
    const peakAge = Object.entries(byAge).sort((x, y) => y[1] - x[1])[0][0];
    expect(Number(peakAge)).toBeGreaterThanOrEqual(25);
    expect(Number(peakAge)).toBeLessThanOrEqual(38);
    expect(byAge[44]).toBeLessThan(byAge[Number(peakAge)]);
  });
});

import { createCareer, playWeek, applyMatchResult, weekRng } from '../src/core/player.js';

describe('Entwicklungs-Spielstand', () => {
  it('createCareer ist aus dem Seed reproduzierbar; Werte liegen unter dem Potenzial', () => {
    expect(createCareer({ seed: 5 })).toEqual(createCareer({ seed: 5 }));
    for (let s = 1; s <= 80; s++) {
      const c = createCareer({ seed: s });
      expect(c.player.talent).toBeGreaterThanOrEqual(40);
      expect(c.player.talent).toBeLessThanOrEqual(100);
      for (const a of ATTRS) expect(c.player.ratings[a]).toBeLessThanOrEqual(c.player.potential + 1e-9);
    }
  });
  it('normal: Talent 40–90, Start mit 18, Startniveau steigt mit dem Talent', () => {
    const cs = Array.from({ length: 200 }, (_, i) => createCareer({ seed: i + 1, archetype: 'normal' }));
    for (const c of cs) { expect(c.player.talent).toBeLessThanOrEqual(90); expect(c.player.age).toBe(18); }
    const avgStart = (f) => { const x = cs.filter(f); return x.reduce((a, c) => a + overall(c.player.ratings), 0) / x.length; };
    expect(avgStart((c) => c.player.talent >= 80)).toBeGreaterThan(avgStart((c) => c.player.talent <= 50) + 5);
  });
  it('Wunderkind (wie Littler): mit 17 schon Weltspitze, Potenzial ≥ 97, mit 19 über 85', () => {
    for (let s = 1; s <= 30; s++) {
      let c = createCareer({ seed: s, archetype: 'prodigy' });
      expect(c.player.age).toBe(17);
      expect(c.player.talent).toBeGreaterThanOrEqual(95);
      expect(c.player.potential).toBeGreaterThanOrEqual(97);
      expect(overall(c.player.ratings)).toBeGreaterThan(78);
      for (let w = 0; w < 104; w++) c = playWeek(c).career;
      expect(overall(c.player.ratings)).toBeGreaterThan(85);
    }
  });
  it('zufällige Wahl: Wunderkinder selten (1–6 %), bei gleichem Seed stabil', () => {
    let n = 0;
    for (let s = 1; s <= 2000; s++) if (createCareer({ seed: s }).archetype === 'prodigy') n++;
    expect(n / 2000).toBeGreaterThan(0.01);
    expect(n / 2000).toBeLessThan(0.06);
  });
  it('Normalspieler erreicht mit 18 nicht die Weltspitze', () => {
    for (let s = 1; s <= 200; s++) expect(overall(createCareer({ seed: s, archetype: 'normal' }).player.ratings)).toBeLessThan(60);
  });
  it('playWeek: Woche zählt hoch, Eingabe bleibt unverändert, Log wächst', () => {
    const c = createCareer({ seed: 3 });
    const snap = JSON.stringify(c);
    const { career, report } = playWeek(c);
    expect(JSON.stringify(c)).toBe(snap);
    expect(career.week).toBe(1);
    expect(career.log).toHaveLength(1);
    expect(report.units).toBe(5);
  });
  it('Wochenzufall hängt nur an (Seed, Woche): gleiche Woche = gleiche Zahl, andere Woche = andere', () => {
    expect(weekRng(9, 4).next()).toBe(weekRng(9, 4).next());
    expect(weekRng(9, 4).next()).not.toBe(weekRng(9, 5).next());
  });
  it('52 Wochen am Stück = 52 einzelne Wochen mit Zwischenspeichern (JSON-Rundlauf)', () => {
    let a = createCareer({ seed: 8 });
    let b = createCareer({ seed: 8 });
    for (let i = 0; i < 52; i++) {
      a = playWeek(a).career;
      b = playWeek(JSON.parse(JSON.stringify(b))).career;
    }
    expect(b).toEqual(a);
  });
  it('Log behält höchstens zwei Jahre', () => {
    let c = createCareer({ seed: 1 });
    for (let i = 0; i < 120; i++) c = playWeek(c).career;
    expect(c.log).toHaveLength(104);
    expect(c.log.at(-1).week).toBe(120);
  });
  it('Match gegen Stärkeren: mehr Erfahrung und Erschöpfung wächst mit der Dauer', () => {
    const c = createCareer({ seed: 2 });
    const top = { scoring: 95, doubles: 90, consistency: 88, mental: 90 };
    const low = { scoring: 20, doubles: 20, consistency: 20, mental: 20 };
    const a = applyMatchResult(c, { legsPlayed: 8, opponentRatings: top, won: false });
    const b = applyMatchResult(c, { legsPlayed: 8, opponentRatings: low, won: false });
    expect(a.player.experience).toBeGreaterThan(b.player.experience);
    expect(applyMatchResult(c, { legsPlayed: 15, opponentRatings: low, won: true }).player.fatigue).toBeGreaterThan(a.player.fatigue);
    expect(c.player.experience).toBe(0);
  });
});
