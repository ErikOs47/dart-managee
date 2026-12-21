// Trainingsfortschritt (Apple-Health-Prinzip: Kennzahl, Zeitraum, Verlauf, Veränderung zum vorigen Zeitraum). Reine Logik.
// Quellen: Sitzungen (Matches, Übungen, Protokoll; `real.sessions`) und die Matchchronik (`matches`).
import { PERIODS } from './mystats.js';
import { YEAR } from './calendar.js';

export const RANGES = [
  { id: '4w', label: '4 W', weeks: 4 },
  { id: '13w', label: '3 M', weeks: 13 },
  { id: 'season', label: 'Saison' },
  { id: '52w', label: 'Jahr', weeks: 52 },
  { id: 'all', label: 'Alle' },
];
export const rangeName = (id) => PERIODS.find((p) => p.id === id)?.label ?? 'Gesamt';

// agg: Summenform je Woche; value: Kennzahl aus Summen; kind: 'line' (Verhältnis) oder 'bar' (Summe)
export const METRICS = {
  avg: { id: 'avg', label: 'Average', unit: '', kind: 'line', digits: 1, minSpan: 4,
    take: (s) => (s.darts > 0 && !s.dblOnly && !s.info ? { a: s.points, b: s.darts } : null), value: (a, b) => (b > 0 ? (a / b) * 3 : null) },
  dbl: { id: 'dbl', label: 'Doppelquote', unit: '%', kind: 'line', digits: 1, minSpan: 6,
    take: (s) => (s.tries > 0 && !s.info ? { a: s.hits, b: s.tries } : null), value: (a, b) => (b > 0 ? (a / b) * 100 : null) },
  f9: { id: 'f9', label: 'First 9', unit: '', kind: 'line', digits: 1, minSpan: 4, source: 'matches',
    take: (m) => (m.f9d > 0 ? { a: m.f9p, b: m.f9d } : null), value: (a, b) => (b > 0 ? (a / b) * 3 : null) },
  c180: { id: 'c180', label: '180er', unit: '', kind: 'bar', digits: 0,
    take: (s) => (s.c180 > 0 && !s.info ? { a: s.c180, b: 1 } : null), value: (a) => a },
  darts: { id: 'darts', label: 'Darts geworfen', unit: '', kind: 'bar', digits: 0,
    take: (s) => (s.darts > 0 ? { a: s.darts, b: 1 } : null), value: (a) => a },
};
export const METRIC_ORDER = ['avg', 'dbl', 'f9', 'c180', 'darts'];

function window(range, week, previous) {
  const r = RANGES.find((x) => x.id === range) ?? RANGES.at(-1);
  if (r.weeks) { const hi = week - (previous ? r.weeks : 0); return { lo: hi - r.weeks, hi }; }
  if (r.id === 'season') { const s0 = Math.floor(week / YEAR) * YEAR; return previous ? { lo: s0 - YEAR - 1, hi: s0 - 1 } : { lo: s0 - 1, hi: Infinity }; }
  return previous ? null : { lo: -Infinity, hi: Infinity };
}

function collect(career, m) {
  const src = m.source === 'matches' ? (career.matches ?? []) : (career.real?.sessions ?? []);
  const out = [];
  for (const s of src) { const t = m.take(s); if (t) out.push({ week: s.week, ...t }); }
  return out;
}

function reduce(m, items) {
  let a = 0, b = 0;
  for (const i of items) { a += i.a; b += i.b; }
  return { n: items.length, value: items.length ? m.value(a, b) : null };
}

/**
 * Verlauf einer Kennzahl: points = ein Wert je Woche mit Daten, summary = Wert im Zeitraum, Vorperiode, Veränderung, Bestwert.
 */
export function progress(career, metricId, range, week = career.week) {
  const m = METRICS[metricId];
  const items = collect(career, m);
  const w = window(range, week, false);
  const pw = window(range, week, true);
  const inW = (i, x) => x && i.week > x.lo && i.week <= x.hi;
  const cur = items.filter((i) => inW(i, w));
  const prev = pw ? items.filter((i) => inW(i, pw)) : [];
  const byWeek = new Map();
  for (const i of cur) { const e = byWeek.get(i.week) ?? []; e.push(i); byWeek.set(i.week, e); }
  const points = [...byWeek.entries()].sort((x, y) => x[0] - y[0]).map(([wk, list]) => ({ week: wk, v: reduce(m, list).value }));
  const now = reduce(m, cur);
  const before = reduce(m, prev);
  const delta = now.value !== null && before.value !== null && m.kind === 'line' ? now.value - before.value : (m.kind === 'bar' && pw && before.n ? now.value - before.value : null);
  const vals = points.map((p) => p.v);
  return {
    metric: m, points, n: now.n, value: now.value, prev: before.value, delta,
    best: vals.length ? Math.max(...vals) : null, avgOfPoints: vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : null,
    weeks: points.length,
  };
}

export function formatMetric(m, v) {
  if (v === null || v === undefined) return '–';
  return v.toFixed(m.digits).replace('.', ',');
}
