// Saisonplan nach dem PDC-Kalender 2027 (Quellen: CONCEPT.md Abschnitt 7g). Spätere Saisons wiederholen dieselben Wochen.
// Ein Eintrag je Turnier und Woche: { id, title, short, place, date: [Monat, Tag], days, k?, open? }.
//   k: Spielwoche, falls nicht die Woche des ersten Tages gemeint ist; open: Termin von der PDC noch nicht bestätigt.
const DAY = 86400000;
const MONDAY1 = Date.UTC(2027, 0, 4); // Montag der ersten Kalenderwoche 2027

const pc = (n, date, place) => ({ id: 'pro', title: `Players Championship ${n}/${n + 1}`, short: `PC ${n}/${n + 1}`, place, date, days: 2 });
const et = (n, date, place) => ({ id: 'euro', title: `European Tour ${n}, ${place}`, short: `ET ${place}`, place, date, days: 3 });
const ct = (n, date, place) => ({ id: 'challenge', title: `Challenge Tour ${n}–${n + 2}`, short: `CT ${n}–${n + 2}`, place, date, days: 3 });

const PLAN = [
  { id: 'qschool', title: 'Q-School', place: 'Milton Keynes und Kalkar', date: [1, 4], days: 7 },
  { id: 'masters', title: 'World Masters', place: 'Milton Keynes', date: [1, 27], days: 5 },
  { id: 'ukopen', title: 'UK Open', place: 'Minehead', date: [3, 5], days: 3 },
  { id: 'league', title: 'Premier League', place: 'London, Finalabend', date: [5, 27], days: 1 },
  { id: 'euroopen', title: 'European Open', place: 'Salzburg', date: [6, 18], days: 3 },
  { id: 'matchplay', title: 'World Matchplay', place: 'Blackpool', date: [7, 17], days: 9, k: 28 },
  { id: 'grandprix', title: 'World Grand Prix', place: 'Leicester', date: [9, 27], days: 7 },
  { id: 'eurochamp', title: 'European Championship', place: 'Dortmund', date: [10, 26], days: 6 },
  { id: 'grandslam', title: 'Grand Slam of Darts', place: 'Wolverhampton', date: [11, 6], days: 9, k: 44 },
  { id: 'pcfinals', title: 'Players Championship Finals', place: 'Minehead', date: [11, 26], days: 3 },
  { id: 'quali', title: 'WM-Qualifikation', place: '', date: [11, 29], days: 1, open: true },
  { id: 'worlds', title: 'Weltmeisterschaft', place: 'London', date: [12, 27], days: 7, open: true },
  pc(1, [2, 8], 'Milton Keynes'), pc(3, [2, 16], 'Wigan'), pc(5, [2, 23], 'Wigan'), pc(7, [3, 15], 'Leicester'), pc(9, [4, 12], 'Wigan'),
  pc(11, [4, 20], 'Leicester'), pc(13, [5, 3], 'Hildesheim'), pc(15, [5, 17], 'Hildesheim'), pc(17, [5, 31], 'Wigan'), pc(19, [6, 15], 'Hildesheim'),
  pc(21, [7, 5], 'Leicester'), pc(23, [7, 27], 'Hildesheim'), pc(25, [8, 24], 'Leicester'), pc(27, [9, 7], 'Leicester'), pc(29, [9, 21], 'Den Bosch'),
  pc(31, [10, 5], 'Wigan'), pc(33, [10, 19], 'Maastricht'),
  et(1, [2, 12], 'Kiel'), et(2, [2, 19], 'Krakau'), et(3, [2, 26], 'Riesa'), et(4, [3, 19], 'Liévin'), et(5, [3, 27], 'München'),
  et(6, [4, 2], 'Sindelfingen'), et(7, [4, 16], 'Göttingen'), et(8, [5, 7], 'Graz'), et(9, [5, 21], 'Prag'), et(10, [7, 9], 'Leverkusen'),
  et(11, [8, 27], 'Bratislava'), et(12, [9, 3], 'Gent'), et(13, [9, 10], 'Basel'), et(14, [10, 8], 'Budapest'), et(15, [10, 15], 'Maastricht'),
  ct(1, [1, 15], 'Milton Keynes'), ct(4, [3, 26], 'Milton Keynes'), ct(7, [4, 30], 'Hildesheim'), ct(10, [5, 28], 'Wigan'), ct(13, [8, 13], 'Milton Keynes'), ct(16, [9, 24], 'Den Bosch'),
];
// Termine, die im Spiel nicht gespielt werden (Einladungs- und Teamwettbewerbe), nur zur Anzeige
const SHOWS = [
  ...Array.from({ length: 16 }, (_, i) => ({ title: `Premier League, Abend ${i + 1}`, place: i ? '' : 'Glasgow', at: Date.UTC(2027, 1, 4 + 7 * i), days: 1 })),
  { title: 'World Cup of Darts', place: 'Frankfurt', at: Date.UTC(2027, 5, 10), days: 4 },
  { title: 'World Series of Darts Finals', place: 'Amsterdam', at: Date.UTC(2027, 8, 16), days: 4 },
];

const place = ({ at, k, ...x }) => { const d = Math.round((at - MONDAY1) / DAY); const week = k ?? Math.floor(d / 7); return { ...x, week, day: d - week * 7 }; };
/** Alle Turniere der Saison mit Spielwoche (0–51) und Tag innerhalb der Woche (0 = Montag, auch negativ). */
export const SEASON = PLAN.map(({ date, ...x }) => place({ short: null, open: false, ...x, at: Date.UTC(2027, date[0] - 1, date[1]) }));
const group = (list) => { const m = new Map(); for (const x of list) m.set(x.week, [...(m.get(x.week) ?? []), x]); return m; };
const BY_WEEK = group(SEASON);
const SHOWS_BY_WEEK = group(SHOWS.map(place));

/** Einträge einer Saisonwoche (0–51). */
export const seasonWeek = (w) => BY_WEEK.get(w) ?? [];
export const seasonShows = (w) => SHOWS_BY_WEEK.get(w) ?? [];
