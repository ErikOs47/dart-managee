// Ökonomie: Kasse, Kosten, Nebenjob, Sponsoren, Ruf.
// Reine Logik: Der Finanzzustand `fin` ist JSON und liegt in der Karriere (career.fin). Preisgeld kommt aus den
// Turnierergebnissen der Welt, die Wochenabrechnung (`settleWeek`) läuft einmal je abgeschlossener Woche.
// Pleite ist ein Hindernis, kein Spielende: Bei negativer Kasse sind kostenpflichtige Turniere nicht anmeldbar (Schulden bleiben, bis Einnahmen sie tilgen).
import { createRng } from './rng.js';

export const START_CASH = 2000;
export const LIVING = 120;       // Lebenshaltung je Woche
export const JOB_PAY = 130;      // Nebenjob je Woche
export const MAX_SPONSORS = 3;
export const OFFER_EVERY = 8;    // Wochen zwischen neuen Angeboten
export const OFFER_VALID = 6;

// Startgeld + Reise je Turnier (Modellwerte; eingeladene Turniere ohne Startgeld)
export const EVENT_COSTS = {
  amateur: { fee: 25, travel: 60 }, challenge: { fee: 50, travel: 120 }, qschool: { fee: 400, travel: 250 },
  quali: { fee: 60, travel: 220 }, pro: { fee: 120, travel: 220 }, premier: { fee: 0, travel: 350 }, euro: { fee: 0, travel: 300 },
  ukopen: { fee: 0, travel: 350 }, euroopen: { fee: 0, travel: 350 }, pcfinals: { fee: 0, travel: 350 }, masters: { fee: 0, travel: 350 }, grandprix: { fee: 0, travel: 400 }, eurochamp: { fee: 0, travel: 400 },
  matchplay: { fee: 0, travel: 400 }, grandslam: { fee: 0, travel: 400 }, league: { fee: 0, travel: 400 }, worlds: { fee: 0, travel: 600 },
};
export const eventCost = (evId) => { const c = EVENT_COSTS[evId] ?? { fee: 0, travel: 0 }; return c.fee + c.travel; };

const SPONSOR_NAMES = ['Brauerei Lindenhof', 'Vektor Sportwetten', 'Nordlicht Energie', 'Aurum Versicherung', 'Kestrel Sportswear', 'Bergmann Bau', 'Halcyon Getränke', 'Torvald Werkzeuge', 'Pixel & Co', 'Zenit Mobilfunk', 'Falkenstein Reisen', 'Ostwind Logistik'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r0 = (x) => Math.round(x);

export function createFinance({ cash = START_CASH } = {}) {
  return { v: 1, cash, reputation: 5, repBoost: 0, repBase: 5, job: true, sponsors: [], offers: [], exhib: [], nextId: 1, totals: { prize: 0, sponsor: 0, job: 0, spent: 0, exhib: 0 }, last: null, log: [] };
}
export const finOf = (career) => career.fin ?? createFinance();

// ---- Ruf --------------------------------------------------------------------

const REP_TABLE = [[1, 100], [8, 88], [16, 78], [32, 66], [64, 52], [128, 38], [220, 20], [480, 0]];
/** Ruf, den ein Weltranglistenplatz auf Dauer trägt (0–100). */
export function reputationTarget(rank) {
  if (rank <= REP_TABLE[0][0]) return REP_TABLE[0][1];
  for (let i = 1; i < REP_TABLE.length; i++) {
    const [r1, v1] = REP_TABLE[i];
    if (rank <= r1) { const [r0_, v0] = REP_TABLE[i - 1]; return v0 + ((v1 - v0) * (rank - r0_)) / (r1 - r0_); }
  }
  return 0;
}
// Ruf-Gewinn für ein Ergebnis: Titel zählen mehr bei höheren Turnieren, Finalisten die Hälfte
const TIER_REP = [0.5, 1, 4, 7, 10, 16];
const repGain = (tier, text) => (text === 'Sieger' ? TIER_REP[tier] : text === 'Finale' ? TIER_REP[tier] * 0.4 : 0);

// ---- Wochenabrechnung ---------------------------------------------------------

export const weeklyCost = () => LIVING;

/** Kann der Spieler sich das Turnier leisten? (Startgeld + Reise, die Kasse darf dadurch nicht negativ werden; spent: schon verplant.) */
export function canAfford(fin, evId, spent = 0) {
  const c = eventCost(evId);
  return c === 0 || fin.cash - spent >= c;
}

/**
 * Wochenabschluss. input: { week, rank, rows } mit rows = Turnierzeilen der Woche, an denen der Mensch teilnahm
 * ({ id, tier, winnerId, human: { text, prize } }). Rückgabe: { fin, report }.
 */
export function settleWeek(fin, { week, rank, rows = [] }) {
  const items = [];
  let cash = fin.cash;
  const add = (label, amount) => { if (amount) { items.push({ label, amount }); cash += amount; } };
  const totals = { ...fin.totals };
  let repBoost = fin.repBoost;

  for (const r of rows) {
    if (!r.human) continue;
    const c = eventCost(r.id);
    add(`${r.name ?? r.id}: Startgeld und Reise`, -c);
    totals.spent += c;
    add(`${r.name ?? r.id}: Preisgeld (${r.human.text})`, r.human.prize);
    totals.prize += r.human.prize;
    repBoost += repGain(r.tier, r.human.text);
  }
  if (fin.job) { add('Nebenjob', JOB_PAY); totals.job += JOB_PAY; }
  const living = LIVING;
  add('Lebenshaltung', -living); totals.spent += living;

  // Sponsoren: wöchentliche Zahlung, Titelprämie, Vertragsende bei verfehlter Bedingung oder Laufzeit
  const sponsors = [];
  const ended = [];
  for (const sp of fin.sponsors) {
    if (rank > sp.maxRank) { ended.push({ ...sp, why: `Weltranglistenplatz ${rank} schlechter als ${sp.maxRank}` }); continue; }
    add(`Sponsor ${sp.name}`, sp.weekly); totals.sponsor += sp.weekly;
    for (const r of rows) if (r.human && r.winnerId === 'me') { add(`Sponsor ${sp.name}: Titelprämie`, sp.bonus); totals.sponsor += sp.bonus; }
    if (week + 1 >= sp.until) ended.push({ ...sp, why: 'Laufzeit beendet' }); else sponsors.push(sp);
  }

  // Ruf: Grundwert zieht langsam zum Rangniveau, Erfolge geben einen abklingenden Zuschlag
  const target = reputationTarget(rank);
  const repBase = fin.repBase + (target - fin.repBase) * 0.03;
  repBoost *= 0.985;
  const reputation = clamp(repBase + Math.min(repBoost, 30), 0, 100);

  // Angebote: abgelaufene entfernen, alle OFFER_EVERY Wochen neue, falls Platz
  let offers = fin.offers.filter((o) => o.validUntil > week + 1);
  let nextId = fin.nextId;
  if ((week + 1) % OFFER_EVERY === 0 && sponsors.length + offers.length < MAX_SPONSORS) {
    const gen = makeOffers({ week: week + 1, rank, reputation, nextId, existing: [...sponsors, ...offers].map((s) => s.name) });
    offers = [...offers, ...gen.offers].slice(0, MAX_SPONSORS - sponsors.length);
    nextId = gen.nextId;
  }

  // Notfall: wer ohne Nebenjob ins Minus rutscht, muss wieder arbeiten gehen (sonst gäbe es keinen Weg zurück)
  let job = fin.job;
  let forcedJob = false;
  if (cash < 0 && !job) { job = true; forcedJob = true; }
  const net = cash - fin.cash;
  const report = { week, items, net, cash, ended, reputation, rank, forcedJob };
  const log = [...fin.log, { week, net, cash }].slice(-104);
  return { fin: { ...fin, job, cash, reputation, repBase, repBoost, sponsors, offers, nextId, totals, last: report, log }, report };
}

// ---- Sponsoren ------------------------------------------------------------------

/** Angebote nach Ruf: Zahlung (20 + 0,05 · Ruf² pro Woche, ±20 %) steigt quadratisch mit dem Ruf, Bedingung: Weltrangplatz bis ca. 1,6 × heute. */
export function makeOffers({ week, rank, reputation, nextId, existing = [] }) {
  const rng = createRng((0x5a17 ^ Math.imul(week + 7, 0x9e3779b1)) >>> 0);
  const names = SPONSOR_NAMES.filter((n) => !existing.includes(n));
  const count = reputation >= 25 ? 2 : 1;
  const offers = [];
  for (let i = 0; i < count && names.length; i++) {
    const name = names.splice(rng.int(names.length), 1)[0];
    const weekly = r0((20 + 0.05 * reputation * reputation) * (0.8 + rng.next() * 0.4));
    offers.push({ id: nextId++, name, weekly, bonus: weekly * 8, maxRank: clamp(r0(rank * 1.6), 8, 480), length: [26, 52, 104][rng.int(3)], validUntil: week + OFFER_VALID });
  }
  return { offers, nextId };
}

export function acceptOffer(fin, offerId, week) {
  const o = fin.offers.find((x) => x.id === offerId);
  if (!o) throw new Error('Angebot nicht mehr verfügbar');
  if (fin.sponsors.length >= MAX_SPONSORS) throw new Error('Mehr als drei Sponsoren gehen nicht');
  return { ...fin, offers: fin.offers.filter((x) => x.id !== offerId), sponsors: [...fin.sponsors, { id: o.id, name: o.name, weekly: o.weekly, bonus: o.bonus, maxRank: o.maxRank, until: week + o.length }] };
}
export const declineOffer = (fin, offerId) => ({ ...fin, offers: fin.offers.filter((x) => x.id !== offerId) });

// ---- Einstellungen ----------------------------------------------------------------------------

export const setJob = (fin, on) => ({ ...fin, job: !!on });

// ---- Exhibitions --------------------------------------------------------------------
// Einladungen zu Schaukämpfen gegen bekannte Spieler: Antrittsgeld (steigt mit dem Ruf), Siegprämie, kleine Reisekosten,
// Ruf-Schub. Zählen nicht für die Rangliste. Die Beträge sind Modellwerte (keine öffentlichen Daten gefunden).

export const EXHIB_TRAVEL = 60;
export const EXHIB_VALID = 4;     // Wochen bis zum Verfall einer Einladung
export const EXHIB_MAX = 2;       // gleichzeitig offene Einladungen
/** Antrittsgeld nach Ruf: 100 + 0,15 · Ruf² (Ruf 5 ≈ 100, 50 ≈ 480, 100 ≈ 1600), auf 10 gerundet. */
export const exhibitionFee = (rep) => Math.round((100 + 0.15 * rep * rep) / 10) * 10;

/**
 * Verfallene Einladungen entfernen und mit einer Wahrscheinlichkeit von 0,25 + Ruf/200 eine neue erzeugen.
 * pool: [{ id, name, rank }] bekannte Gegner, bestplatzierte zuerst (ohne den Menschen). Gegner stammen aus den Plätzen 1 … max(16, eigener Rang).
 */
export function refreshExhibitions(fin, { week, seed, pool, rank }) {
  let exhib = (fin.exhib ?? []).filter((o) => o.until > week);
  if (exhib.length >= EXHIB_MAX || !pool.length) return { ...fin, exhib };
  const rng = createRng((seed ^ Math.imul(week + 91, 0x9e3779b1) ^ 0x5eed) >>> 0);
  if (rng.next() >= 0.25 + fin.reputation / 200) return { ...fin, exhib };
  const cand = pool.filter((p) => p.rank <= Math.max(16, rank) && !exhib.some((o) => o.oppId === p.id));
  if (!cand.length) return { ...fin, exhib };
  const opp = cand[rng.int(cand.length)];
  const fee = exhibitionFee(fin.reputation);
  const id = `x${week}`;
  exhib = [...exhib, { id, week, until: week + EXHIB_VALID, oppId: opp.id, oppName: opp.name, oppRank: opp.rank, fee, bonus: Math.round((fee * 0.3) / 10) * 10, travel: EXHIB_TRAVEL, format: 'legs3' }];
  return { ...fin, exhib };
}

export const canAffordExhibition = (fin, offer) => fin.cash >= offer.travel;

/** Exhibition gespielt: Antrittsgeld (+ Siegprämie) minus Reise, Ruf-Schub, Einladung entfällt. */
export function settleExhibition(fin, offerId, { won }) {
  const o = (fin.exhib ?? []).find((x) => x.id === offerId);
  if (!o) throw new Error('Einladung nicht mehr verfügbar');
  const income = o.fee + (won ? o.bonus : 0);
  const net = income - o.travel;
  return {
    ...fin,
    cash: fin.cash + net,
    repBoost: fin.repBoost + (won ? 1 : 0.4),
    exhib: fin.exhib.filter((x) => x.id !== offerId),
    totals: { ...fin.totals, exhib: (fin.totals.exhib ?? 0) + income, spent: fin.totals.spent + o.travel },
    log: fin.log,
  };
}
