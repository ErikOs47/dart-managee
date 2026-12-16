// Rangliste: Preisgeld der letzten 24 Monate (104 Wochen), wie im Profidarts üblich.
// Tourkarte: die Top 112 der Rangliste plus Q-School-Karten (zwei Jahre gültig, höchstens 16 aktiv) = 128.
// Gleichstand: höhere Spielstärke zuerst, dann ID.
import { overall } from './player.js';
import { RANK_CARDS } from './calendar.js';

export const RANKING_WEEKS = 104;
export const TOUR_CARDS = 128;

/** Preisgeld je Spieler im Fenster (week − 104, week]. ledger: [{ week, prizes: { id: Betrag } }]. */
export function moneyTable(ledger, week) {
  const money = new Map();
  for (const entry of ledger) {
    if (entry.week <= week - RANKING_WEEKS || entry.week > week) continue;
    for (const [id, amount] of Object.entries(entry.prizes)) money.set(id, (money.get(id) ?? 0) + amount);
  }
  return money;
}

/** Sortierte Rangliste aktiver Spieler: [{ rank, id, money, tourCard }]. cards: { id: Ablaufwoche } der Q-School-Karten. */
export function rankTable(players, ledger, week, cards = {}) {
  const money = moneyTable(ledger, week);
  const rows = players.map((p) => ({ id: p.id, money: money.get(p.id) ?? 0, ovr: overall(p.ratings) }));
  rows.sort((a, b) => b.money - a.money || b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
  return rows.map((r, i) => ({ rank: i + 1, id: r.id, money: r.money, tourCard: i < RANK_CARDS || (cards[r.id] ?? -Infinity) > week }));
}

/** Rang nach reiner Spielstärke (1 = stärkster); eigene Werte können außerhalb des Pools liegen. */
export function strengthRank(players, ratings) {
  const mine = overall(ratings);
  return 1 + players.filter((p) => overall(p.ratings) > mine).length;
}
