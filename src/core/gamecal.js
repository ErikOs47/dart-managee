// Kalenderdarstellung der Spielwochen (reine Logik): jede Spielwoche erhält ein Datum (Montag der ISO-Kalenderwoche
// KW+1 im Jahr START_YEAR + Saison − 1). Rein darstellend; das Spiel rechnet weiter in Wochen (52 je Saison).
import { YEAR } from './calendar.js';

export const START_YEAR = 2027;
const DAY = 86400000;
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const DOW = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Anzeige der Spielwoche: 1–52 innerhalb der Saison (intern zählt das Spiel ab 0 durch). */
export const weekNo = (week) => (((week % YEAR) + YEAR) % YEAR) + 1;
/** Kurzform für Listen und Achsen: „W5“, ab der zweiten Saison mit Saison: „S2·W5“. */
export const weekTag = (week) => (week < YEAR ? `W${weekNo(week)}` : `S${Math.floor(week / YEAR) + 1}·W${weekNo(week)}`);

const utc = (y, m, d) => Date.UTC(y, m, d);
const dowMon = (ms) => (new Date(ms).getUTCDay() + 6) % 7; // 0 = Montag

/** Montag der ersten ISO-Woche (enthält den 4. Januar). */
const monday1 = (y) => utc(y, 0, 4) - dowMon(utc(y, 0, 4)) * DAY;

/** Beginn (Montag, UTC-ms) einer Spielwoche. */
export function weekStart(week) {
  const y = Math.floor(week / YEAR);
  const k = ((week % YEAR) + YEAR) % YEAR;
  return monday1(START_YEAR + y) + k * 7 * DAY;
}

/** Spielwoche zu einem Montag (UTC-ms) oder null, wenn kein Spielwochenbeginn (z. B. 53. ISO-Woche, Zeit vor dem Start). */
export function weekAt(ms) {
  const yr = new Date(ms + 3 * DAY).getUTCFullYear();
  for (const y of [yr - 1, yr, yr + 1]) {
    const k = (ms - monday1(y)) / (7 * DAY);
    if (Number.isInteger(k) && k >= 0 && k < YEAR && y >= START_YEAR) return (y - START_YEAR) * YEAR + k;
  }
  return null;
}

/** Monatsindex (Jahr · 12 + Monat) des Monats, in den der Donnerstag der Woche fällt (ISO-Regel). */
export function monthOfWeek(week) {
  const d = new Date(weekStart(week) + 3 * DAY);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}
export const monthLabel = (idx) => `${MONTHS[idx % 12]} ${Math.floor(idx / 12)}`;

/** Zeilen (Wochen, Mo–So) eines Monatsgitters; `week` ist null, wenn die Zeile keiner Spielwoche entspricht. */
export function monthRows(idx) {
  const y = Math.floor(idx / 12);
  const m = idx % 12;
  const first = utc(y, m, 1);
  const last = utc(y, m + 1, 0);
  const rows = [];
  for (let t = first - dowMon(first) * DAY; t <= last; t += 7 * DAY) {
    const week = weekAt(t);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const dt = new Date(t + i * DAY);
      days.push({ d: dt.getUTCDate(), m: dt.getUTCMonth(), inMonth: dt.getUTCMonth() === m && dt.getUTCFullYear() === y });
    }
    rows.push({ week, days, belongs: week !== null && monthOfWeek(week) === idx });
  }
  return rows;
}

const SHORT = (d) => { const m = MONTHS[d.getUTCMonth()]; return m.length > 4 ? `${m.slice(0, 3)}.` : m; };
/** Termin in einer Spielwoche, z. B. „Fr 12.–So 14. Feb.“; day = 0 ist Montag. */
export function dayRange(week, day, days = 1) {
  const a = new Date(weekStart(week) + day * DAY);
  const b = new Date(weekStart(week) + (day + days - 1) * DAY);
  const dow = (d) => DOW[(d.getUTCDay() + 6) % 7];
  if (days === 1) return `${dow(a)} ${a.getUTCDate()}. ${SHORT(a)}`;
  return `${dow(a)} ${a.getUTCDate()}.${a.getUTCMonth() === b.getUTCMonth() ? '' : ` ${SHORT(a)}`}–${dow(b)} ${b.getUTCDate()}. ${SHORT(b)}`;
}

/** „16.–22. März“ oder „29. Dez.–4. Jan.“ */
export function weekRange(week) {
  const a = new Date(weekStart(week));
  const b = new Date(weekStart(week) + 6 * DAY);
  const mon = (d) => MONTHS[d.getUTCMonth()];
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()}.–${b.getUTCDate()}. ${mon(b)}`
    : `${a.getUTCDate()}. ${mon(a).slice(0, 3)}.–${b.getUTCDate()}. ${mon(b).slice(0, 3)}.`;
}
