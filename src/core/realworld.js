// Echte Profis in der Welt: Name, Land, Geburtsdatum, Preisgeld der Weltrangliste und Average (src/data/pros.js, Quellen dort).
// Reine Logik. Die übrigen Plätze der Welt füllen erfundene Spieler unterhalb des Profiniveaus (world.js).
//
// Echt: Name, Land, Alter (soweit bekannt), Preisgeld und damit der Startrang, Tourkarte, Average (soweit genug Matches vorliegen).
// Geschätzt: Average ohne Messwerte (aus dem Rang), Doppelstärke, Konstanz, Mental, Ausdauer, Talent, Alterungsprofil, fehlende Alter.
import { PROS } from '../data/pros.js';
import { ATTRS } from './player.js';
import { RANKING_WEEKS } from './ranking.js';
import { ratingFromAverage } from './reallife.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const START = 2027;        // Stand der Daten: Jahresbeginn 2027
export const PRIOR_MATCHES = 6;   // so viele Matches wiegt die Schätzung aus dem Rang gegen den gemessenen Average
export const FILL_MONEY = 1500;   // erfundene Spieler stehen mit höchstens so viel Preisgeld in der Startrangliste
export const FILL_MAX = 80;       // … und starten höchstens mit dieser Stärke je Attribut

/** Erwarteter Average eines Ranglistenplatzes: Gerade über log2(Rang), an die Daten angepasst (Platz 1–128), dahinter steiler. */
export const expectedAvg = (rank) => 101.2 - 1.63 * Math.log2(rank) - 0.9 * Math.max(0, Math.log2(rank / 64));
/** Average im Spiel: gemessen; bei wenigen Matches zur Erwartung des Rangs gezogen. */
export const gameAvg = ({ avg, n, rank }) => (avg ? (avg * n + expectedAvg(rank) * PRIOR_MATCHES) / (n + PRIOR_MATCHES) : expectedAvg(rank));

/** Alle Profis: { name, country, born (Dezimaljahr oder null), money (Pfund), avg, n (Matches), card, rank }. */
export const proList = () => PROS.map(([name, country, born, money, avg, n, card], i) => ({ name, country, born, money: Math.round(money * 1000), avg, n, card: !!card, rank: i + 1 }));

/** Werte eines Profis: Attribute aus dem Average, Streuung je Spieler, Potenzial nach Alter. */
export function proValues(pro, rng, traits) {
  const age = Math.round((pro.born ? START - pro.born : 24 + rng.next() * 18) * 100) / 100;
  const level = ratingFromAverage(gameAvg(pro));
  const spread = { scoring: 0, doubles: 2, checkout: 2, consistency: 4, mental: 4, stamina: 5 };
  const ratings = Object.fromEntries(ATTRS.map((a) => [a, clamp(level + rng.gauss() * spread[a], 30, 100)]));
  // Junge Spieler haben noch Luft nach oben, ab Ende zwanzig ist das Niveau erreicht
  const room = clamp((28 - age) * 0.9, 0, 9);
  const potential = Math.round(clamp(level + room + 1, 40, 99));
  const talent = Math.round(clamp((potential - 45) * 2, 10, 100));
  const caps = Object.fromEntries(ATTRS.map((a) => [a, Math.max(traits.caps[a], Math.ceil((ratings[a] - potential) * 10) / 10) + 0])); // „+ 0“: keine −0 im Spielstand
  return { age, ratings, potential, talent, traits: { ...traits, caps } };
}

/**
 * Setzt die Startrangliste auf das echte Preisgeld: die Vorgeschichte verteilt es auf die Wochen (so läuft es wie in der
 * Realität nach und nach aus), die Summe je Profi entspricht der echten Order of Merit.
 */
export function realLedger(all, players, week) {
  const ledger = all.filter((e) => e.week > week - RANKING_WEEKS);
  const expired = all.filter((e) => e.week <= week - RANKING_WEEKS); // zählt nicht mehr, bleibt unverändert
  const sum = new Map();
  for (const e of ledger) for (const [id, a] of Object.entries(e.prizes)) sum.set(id, (sum.get(id) ?? 0) + a);
  const factor = new Map();
  const missing = [];
  for (const p of players) {
    const have = sum.get(p.id) ?? 0;
    if (!p.pro) factor.set(p.id, have > FILL_MONEY ? FILL_MONEY / have : 1);
    else if (have > 0) factor.set(p.id, p.pro.money / have);
    else missing.push(p);
  }
  const out = ledger.map((e) => ({ ...e, prizes: Object.fromEntries(Object.entries(e.prizes).map(([id, a]) => [id, Math.round(a * (factor.get(id) ?? 1))])) }));
  for (const p of missing) for (const back of [20, 60]) { const e = out.find((x) => x.week === week - back); if (e) e.prizes[p.id] = Math.round(p.pro.money / 2); }
  // Rundungsrest in die letzte Woche mit Preisgeld, damit die Summe genau stimmt
  for (const p of players) {
    if (!p.pro) continue;
    const mine = out.filter((e) => e.prizes[p.id] > 0);
    const rest = p.pro.money - mine.reduce((t, e) => t + e.prizes[p.id], 0);
    const big = mine.sort((a, b) => b.prizes[p.id] - a.prizes[p.id])[0];
    if (big) big.prizes[p.id] += rest;
  }
  return [...expired, ...out];
}
