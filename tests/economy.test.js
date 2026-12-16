import { describe, it, expect } from 'vitest';
import {
  createFinance, finOf, settleWeek, reputationTarget, eventCost, canAfford, effectivePlan, trainingOpts, weeklyCost, makeOffers, acceptOffer, declineOffer,
  setJob, setStaff, buyGear, STAFF, LIVING, JOB_PAY, START_CASH, MAX_SPONSORS, EVENT_COSTS,
} from '../src/core/economy.js';
import { gearPrefs, gearFit, gearOffsets, applyGear, gearFeel, DEFAULT_GEAR, partPrice, BARREL_WEIGHTS, FLIGHTS, SHAFTS } from '../src/core/gear.js';
import { createCareer, advanceWeek, createPlayer, ATTRS, defaultPlan } from '../src/core/player.js';
import { createRng } from '../src/core/rng.js';

const row = (id, text, prize, extra = {}) => ({ id, name: id, tier: 2, winnerId: 'x', human: { text, prize }, ...extra });

describe('Finanzen', () => {
  it('Start: 2000 € Kasse, Nebenjob an, keine Sponsoren, Standardwerte für alte Spielstände', () => {
    const f = createFinance();
    expect(f.cash).toBe(START_CASH);
    expect(f.job).toBe(true);
    expect(f.sponsors).toEqual([]);
    expect(finOf({}).cash).toBe(START_CASH);
    expect(createCareer({ seed: 1 }).fin.cash).toBe(START_CASH);
  });
  it('Woche ohne Turnier: Lebenshaltung gegen Nebenjob, Kasse bleibt nahezu gleich', () => {
    const { fin, report } = settleWeek(createFinance(), { week: 0, rank: 400 });
    expect(report.net).toBe(JOB_PAY - LIVING);
    expect(fin.cash).toBe(START_CASH + JOB_PAY - LIVING);
  });
  it('ohne Nebenjob läuft die Kasse leer, mit Staff kostet es mehr', () => {
    let f = setStaff(setStaff(setJob(createFinance(), false), 'coach', 2), 'physio', 1);
    expect(weeklyCost(f)).toBe(LIVING + STAFF.coach[2].cost + STAFF.physio[1].cost);
    const { report } = settleWeek(f, { week: 0, rank: 400 });
    expect(report.net).toBe(-weeklyCost(f));
  });
  it('Turnierzeilen: Startgeld und Reise abgezogen, Preisgeld addiert, Summen gebucht', () => {
    const { fin, report } = settleWeek(createFinance(), { week: 3, rank: 300, rows: [row('amateur', 'Letzte 64', 60), row('challenge', 'Sieger', 6000)] });
    const costs = eventCost('amateur') + eventCost('challenge');
    expect(report.net).toBe(60 + 6000 - costs + JOB_PAY - LIVING);
    expect(fin.totals.prize).toBe(6060);
    expect(fin.totals.spent).toBe(costs + LIVING);
    expect(report.items.some((i) => i.label.includes('Preisgeld'))).toBe(true);
  });
  it('Reise und Startgeld: Majors ohne Startgeld, WM mit höchster Reise, jedes Turnier hat Kosten', () => {
    for (const id of ['amateur', 'challenge', 'qschool', 'quali', 'pro', 'premier', 'matchplay', 'grandslam', 'league', 'worlds']) expect(EVENT_COSTS[id]).toBeDefined();
    expect(EVENT_COSTS.worlds.fee).toBe(0);
    expect(eventCost('worlds')).toBeGreaterThan(eventCost('pro'));
    expect(eventCost('pro')).toBeGreaterThan(eventCost('amateur'));
  });
  it('Pleite: ohne Geld keine kostenpflichtige Anmeldung, Trainer und Physio ausgesetzt', () => {
    const broke = { ...setStaff(createFinance({ cash: 50 }), 'coach', 2), cash: -10 };
    expect(canAfford(broke, 'pro')).toBe(false);
    expect(canAfford({ ...broke, cash: 5000 }, 'pro')).toBe(true);
    expect(trainingOpts(broke)).toEqual({});
    expect(trainingOpts({ ...broke, cash: 100 }).boost).toBe(STAFF.coach[2].boost);
    expect(weeklyCost(broke)).toBe(LIVING);
  });
  it('Notfall: wer ohne Nebenjob ins Minus rutscht, geht automatisch wieder arbeiten', () => {
    const f = setJob(createFinance({ cash: 50 }), false);
    const { fin, report } = settleWeek(f, { week: 0, rank: 400 });
    expect(fin.cash).toBeLessThan(0);
    expect(fin.job).toBe(true);
    expect(report.forcedJob).toBe(true);
    expect(settleWeek(setJob(createFinance(), false), { week: 0, rank: 400 }).fin.job).toBe(false);
  });
  it('Nebenjob nimmt die letzten zwei Trainingstage', () => {
    const plan = ['scoring', 'doubles', 'mental', 'stamina', 'consistency', 'checkout', 'scoring'];
    expect(effectivePlan(createFinance(), plan)).toEqual([...plan.slice(0, 5), 'rest', 'rest']);
    expect(effectivePlan(setJob(createFinance(), false), plan)).toEqual(plan);
  });
});

describe('Ruf und Sponsoren', () => {
  it('Ruf-Ziel sinkt mit dem Rang, Spanne 0–100', () => {
    let prev = 101;
    for (const r of [1, 4, 8, 16, 32, 64, 128, 220, 300, 480]) { const v = reputationTarget(r); expect(v).toBeLessThanOrEqual(prev); prev = v; }
    expect(reputationTarget(1)).toBe(100);
    expect(reputationTarget(480)).toBe(0);
  });
  it('Ruf steigt mit Titeln (stärker bei höheren Turnieren) und fällt langsam zurück', () => {
    const base = createFinance();
    const win = settleWeek(base, { week: 0, rank: 300, rows: [row('pro', 'Sieger', 30000, { tier: 2 })] }).fin;
    const small = settleWeek(base, { week: 0, rank: 300, rows: [row('amateur', 'Sieger', 2000, { tier: 0, winnerId: 'me' })] }).fin;
    expect(win.reputation).toBeGreaterThan(small.reputation);
    expect(small.reputation).toBeGreaterThanOrEqual(base.reputation - 1);
    let f = win;
    for (let w = 1; w < 80; w++) f = settleWeek(f, { week: w, rank: 300 }).fin;
    expect(f.repBoost).toBeLessThan(win.repBoost * 0.4); // der Erfolgszuschlag klingt ab, der Grundwert folgt dem Rang
  });
  it('Angebote alle 8 Wochen, höherer Ruf = höhere Zahlung, nie mehr als 3 Sponsoren', () => {
    let f = createFinance();
    for (let w = 0; w < 7; w++) f = settleWeek(f, { week: w, rank: 150 }).fin;
    expect(f.offers).toHaveLength(0);
    f = settleWeek(f, { week: 7, rank: 150 }).fin;
    expect(f.offers.length).toBeGreaterThan(0);
    const low = makeOffers({ week: 8, rank: 400, reputation: 5, nextId: 1 }).offers[0].weekly;
    const high = makeOffers({ week: 8, rank: 3, reputation: 90, nextId: 1 }).offers[0].weekly;
    expect(high).toBeGreaterThan(low * 8);
    let g = createFinance();
    g = { ...g, offers: Array.from({ length: 4 }, (_, i) => ({ id: i + 1, name: `S${i}`, weekly: 100, bonus: 800, maxRank: 300, length: 52, validUntil: 99 })) };
    for (let i = 1; i <= MAX_SPONSORS; i++) g = acceptOffer(g, i, 0);
    expect(() => acceptOffer(g, 4, 0)).toThrow();
    expect(declineOffer(g, 4).offers).toHaveLength(0);
  });
  it('Sponsor zahlt wöchentlich und Titelprämie, endet bei verfehlter Rangbedingung oder nach Laufzeit', () => {
    let f = { ...createFinance(), offers: [{ id: 1, name: 'Testbräu', weekly: 200, bonus: 1600, maxRank: 100, length: 4, validUntil: 9 }], nextId: 2 };
    f = acceptOffer(f, 1, 0);
    const r1 = settleWeek(f, { week: 0, rank: 80 });
    expect(r1.report.net).toBe(JOB_PAY - LIVING + 200);
    const win = settleWeek(f, { week: 0, rank: 80, rows: [row('amateur', 'Sieger', 2000, { winnerId: 'me', tier: 0 })] });
    expect(win.report.items.some((i) => i.label.includes('Titelprämie') && i.amount === 1600)).toBe(true);
    const lost = settleWeek(f, { week: 0, rank: 150 });
    expect(lost.fin.sponsors).toHaveLength(0);
    expect(lost.report.ended[0].why).toMatch(/Weltranglistenplatz/);
    let g = f;
    for (let w = 0; w < 4; w++) g = settleWeek(g, { week: w, rank: 80 }).fin;
    expect(g.sponsors).toHaveLength(0);
  });
  it('deterministisch und JSON-fest', () => {
    const run = () => { let f = createFinance(); for (let w = 0; w < 30; w++) f = settleWeek(f, { week: w, rank: 120, rows: w % 3 ? [] : [row('pro', 'Letzte 64', 1000)] }).fin; return f; };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
    expect(JSON.parse(JSON.stringify(run()))).toEqual(run());
  });
});

describe('Trainer und Physio wirken im Training', () => {
  const mk = () => createPlayer({ age: 20, talent: 70, potential: 85, level: 50, seed: 5 });
  const plan = defaultPlan();
  it('Trainer: höherer Ertrag je Woche (Erwartungswert)', () => {
    const base = advanceWeek(mk(), plan, createRng(1), { noise: false }).player.ratings;
    const coached = advanceWeek(mk(), plan, createRng(1), { noise: false, boost: STAFF.coach[2].boost }).player.ratings;
    const sum = (r) => ATTRS.reduce((s, a) => s + r[a], 0);
    expect(sum(coached)).toBeGreaterThan(sum(base));
  });
  it('Physio: weniger Erschöpfung nach der Woche und seltener verletzt', () => {
    const tired = { ...mk(), fatigue: 70 };
    const a = advanceWeek(tired, plan, createRng(2), { noise: false }).player.fatigue;
    const b = advanceWeek(tired, plan, createRng(2), { noise: false, recoveryMul: 1.1 }).player.fatigue;
    expect(b).toBeLessThan(a);
    let hurt0 = 0; let hurt1 = 0;
    for (let s = 1; s <= 400; s++) {
      const p = { ...mk(), fatigue: 95 };
      if (advanceWeek(p, plan, createRng(s)).report.newInjury) hurt0++;
      if (advanceWeek(p, plan, createRng(s), { fragilityMul: 0.7 }).report.newInjury) hurt1++;
    }
    expect(hurt1).toBeLessThan(hurt0);
  });
});

describe('Ausrüstung', () => {
  it('Vorlieben sind deterministisch und liegen im Wertebereich, verschiedene Seeds verschieden', () => {
    expect(gearPrefs(5)).toEqual(gearPrefs(5));
    const all = Array.from({ length: 60 }, (_, i) => gearPrefs(i + 1));
    for (const p of all) { expect(BARREL_WEIGHTS[0]).toBeLessThanOrEqual(p.idealWeight); expect(p.idealWeight).toBeLessThanOrEqual(28); expect(FLIGHTS).toContain(p.bestFlight); expect(p.secondFlight).not.toBe(p.bestFlight); expect(SHAFTS).toContain(p.shaft); }
    expect(new Set(all.map((p) => p.idealWeight)).size).toBeGreaterThan(3);
  });
  it('Passung: ideales Gewicht 1, fünf Gramm daneben 0; Lieblingsflight 1, zweiter 0,5', () => {
    const prefs = { idealWeight: 22, bestFlight: 'slim', secondFlight: 'kite', shaft: 'long' };
    const g = (w, f, s) => ({ barrel: { weight: w, tier: 0 }, flight: { shape: f, tier: 0 }, shaft: { length: s, tier: 0 } });
    expect(gearFit(g(22, 'slim', 'long'), prefs)).toEqual({ barrel: 1, flight: 1, shaft: 1 });
    expect(gearFit(g(28, 'kite', 'short'), prefs)).toEqual({ barrel: 0, flight: 0.5, shaft: 0 });
  });
  it('Zuschläge bleiben klein: bestes gegen schlechtestes Setup unterscheidet sich um höchstens ~8 Punkte, Standardausrüstung um unter 3', () => {
    let maxSpread = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const prefs = gearPrefs(seed);
      const best = { barrel: { weight: prefs.idealWeight, tier: 2 }, flight: { shape: prefs.bestFlight, tier: 2 }, shaft: { length: prefs.shaft, tier: 2 } };
      const worst = { barrel: { weight: prefs.idealWeight >= 23 ? 18 : 28, tier: 0 }, flight: { shape: FLIGHTS.find((f) => f !== prefs.bestFlight && f !== prefs.secondFlight), tier: 0 }, shaft: { length: SHAFTS.find((s) => s !== prefs.shaft), tier: 0 } };
      const ob = gearOffsets(best, prefs); const ow = gearOffsets(worst, prefs);
      for (const k of ['scoring', 'doubles', 'consistency']) { expect(ob[k]).toBeLessThanOrEqual(4.5); expect(ow[k]).toBeGreaterThanOrEqual(-2.5); maxSpread = Math.max(maxSpread, ob[k] - ow[k]); }
      const d = gearOffsets(DEFAULT_GEAR, prefs);
      expect(Math.abs(d.scoring)).toBeLessThan(3);
    }
    expect(maxSpread).toBeLessThan(8);
    expect(maxSpread).toBeGreaterThan(3);
  });
  it('Qualität allein ersetzt Passung nicht: schlecht passendes Profi-Barrel schlägt ideales Einsteiger-Barrel nicht beim Scoring um mehr als 1,5', () => {
    const prefs = { idealWeight: 22, bestFlight: 'slim', secondFlight: 'kite', shaft: 'long' };
    const mk = (w, tier) => ({ barrel: { weight: w, tier }, flight: { shape: 'slim', tier: 0 }, shaft: { length: 'long', tier: 0 } });
    expect(gearOffsets(mk(22, 0), prefs).scoring).toBeGreaterThan(gearOffsets(mk(28, 2), prefs).scoring);
  });
  it('applyGear verändert nur Scoring, Doppel, Konstanz und begrenzt auf 1–100', () => {
    const p = createPlayer({ level: 99, seed: 1 });
    const q = applyGear(p, { barrel: { weight: gearPrefs(3).idealWeight, tier: 2 }, flight: { shape: gearPrefs(3).bestFlight, tier: 2 }, shaft: { length: gearPrefs(3).shaft, tier: 2 } }, 3);
    for (const a of ATTRS) expect(q.ratings[a]).toBeLessThanOrEqual(100);
    expect(q.ratings.mental).toBe(p.ratings.mental);
    expect(q.ratings.scoring).toBeGreaterThanOrEqual(p.ratings.scoring);
    expect(p.ratings.scoring).toBe(createPlayer({ level: 99, seed: 1 }).ratings.scoring); // Eingabe unverändert
  });
  it('Gefühl nennt die Passung in Worten', () => {
    const prefs = { idealWeight: 22, bestFlight: 'slim', secondFlight: 'kite', shaft: 'long' };
    expect(gearFeel({ barrel: { weight: 22, tier: 0 }, flight: { shape: 'slim', tier: 0 }, shaft: { length: 'long', tier: 0 } }, prefs)).toEqual({ barrel: 'sehr gut', flight: 'sehr gut', shaft: 'sehr gut' });
    expect(gearFeel({ barrel: { weight: 28, tier: 0 }, flight: { shape: 'pear', tier: 0 }, shaft: { length: 'short', tier: 0 } }, prefs)).toEqual({ barrel: 'ungewohnt', flight: 'ungewohnt', shaft: 'ungewohnt' });
  });
  it('Kauf zieht den Preis ab und ersetzt das Teil; ohne Geld Fehler, Karriere unverändert', () => {
    const c = createCareer({ seed: 2 });
    const bought = buyGear(c, 'barrel', { weight: 24, tier: 1 });
    expect(bought.gear.barrel).toEqual({ weight: 24, tier: 1 });
    expect(bought.fin.cash).toBe(c.fin.cash - partPrice('barrel', 1));
    expect(c.gear.barrel.weight).toBe(22);
    const poor = { ...c, fin: { ...c.fin, cash: 10 } };
    expect(() => buyGear(poor, 'barrel', { weight: 24, tier: 2 })).toThrow();
  });
});
