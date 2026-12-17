import { describe, it, expect } from 'vitest';
import {
  createFinance, finOf, settleWeek, reputationTarget, eventCost, canAfford, weeklyCost, makeOffers, acceptOffer, declineOffer,
  setJob, LIVING, JOB_PAY, START_CASH, MAX_SPONSORS, EVENT_COSTS,
} from '../src/core/economy.js';
import { createRealCareer } from '../src/core/reallife.js';
import { createRng } from '../src/core/rng.js';

const row = (id, text, prize, extra = {}) => ({ id, name: id, tier: 2, winnerId: 'x', human: { text, prize }, ...extra });

describe('Finanzen', () => {
  it('Pleite: ohne Geld keine kostenpflichtige Anmeldung, Lebenshaltung bleibt', () => {
    const broke = { ...createFinance({ cash: 50 }), cash: -10 };
    expect(canAfford(broke, 'pro')).toBe(false);
    expect(canAfford({ ...broke, cash: 5000 }, 'pro')).toBe(true);
    expect(weeklyCost(broke)).toBe(LIVING);
  });
  it('ohne Nebenjob läuft die Kasse leer', () => {
    const f = setJob(createFinance(), false);
    const { report } = settleWeek(f, { week: 0, rank: 400 });
    expect(report.net).toBe(-LIVING);
  });
  it('Start: 2000 € Kasse, Nebenjob an, keine Sponsoren, Standardwerte für alte Spielstände', () => {
    const f = createFinance();
    expect(f.cash).toBe(START_CASH);
    expect(f.job).toBe(true);
    expect(f.sponsors).toEqual([]);
    expect(finOf({}).cash).toBe(START_CASH);
    expect(createRealCareer({ seed: 1 }).fin.cash).toBe(START_CASH);
  });
  it('Woche ohne Turnier: Lebenshaltung gegen Nebenjob, Kasse bleibt nahezu gleich', () => {
    const { fin, report } = settleWeek(createFinance(), { week: 0, rank: 400 });
    expect(report.net).toBe(JOB_PAY - LIVING);
    expect(fin.cash).toBe(START_CASH + JOB_PAY - LIVING);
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
  it('Notfall: wer ohne Nebenjob ins Minus rutscht, geht automatisch wieder arbeiten', () => {
    const f = setJob(createFinance({ cash: 50 }), false);
    const { fin, report } = settleWeek(f, { week: 0, rank: 400 });
    expect(fin.cash).toBeLessThan(0);
    expect(fin.job).toBe(true);
    expect(report.forcedJob).toBe(true);
    expect(settleWeek(setJob(createFinance(), false), { week: 0, rank: 400 }).fin.job).toBe(false);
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
