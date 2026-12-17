// Trainingsspiele (Übungen am echten Board). Reine Logik, JSON-fest.
// Zustand: { id, params, entries }. Alles Weitere (Ziel, Punkte, Ende, Sitzung) wird aus den Eingaben abgeleitet;
// Rückgängig = letzte Eingabe entfernen. Die Übungen orientieren sich an den Übungsspielen von DartsMind
// (Around the Clock, JDC Challenge, 41–60, Catch 40, 9 Darts Double Out 121/81, 99 Darts at XX, Round the World,
// Bob's 27, Random Checkout, 170, Cricket Count Up, Count Up). Regeln siehe CONCEPT.md; wo Quellen sich unterscheiden,
// steht es dort.
//
// Wirkung auf die Werte (Sitzung fürs Real-Life-Protokoll, reallife.js):
//   avg      → Darts und Punkte zählen für den Average (Scoring-Runde, Count Up)
//   doubles  → nur Doppelversuche und -treffer zählen (dblOnly), nicht der Average
//   none     → nur Protokoll, ohne Einfluss auf die Schätzung (info)
import { createRng } from './rng.js';

const IMPOSSIBLE_VISIT = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
const BOGEY = new Set([159, 162, 163, 165, 166, 168, 169]);
/** Wert, der mit drei Darts und Doppelabschluss ausgemacht werden kann (2–170 ohne die sechs unmöglichen). */
export const CHECKABLE = Array.from({ length: 169 }, (_, i) => i + 2).filter((n) => !BOGEY.has(n));

const int = (v, lo, hi, msg = 'Ungültige Eingabe') => { if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(msg); return v; };
const sum = (a) => a.reduce((x, y) => x + y, 0);
const tag = (week, spec, extra) => ({ week, kind: 'drill', drill: spec.id, name: spec.name, ...extra });

// ---- Übungen ----------------------------------------------------------------------------------

const scoringLike = (id, name, visits, desc) => ({
  id, name, desc, measures: 'avg', input: 'number',
  total: () => visits,
  prompt: (e) => ({ title: `Aufnahme ${e.length + 1} / ${visits}`, hint: id === 'scoring' ? 'Frei auf Scoring werfen (meist T20), Summe der drei Darts eintippen.' : 'Drei Darts auf beliebige Felder, Summe eintippen (Bull zählt 50).' }),
  range: () => ({ min: 0, max: 180 }),
  check: (v) => { int(v, 0, 180); if (IMPOSSIBLE_VISIT.has(v)) throw new Error('Diese Summe ist mit drei Darts nicht möglich'); },
  done: (e) => e.length >= visits,
  summary: (e) => ({ main: e.length ? `Ø ${(sum(e) / (e.length * 3) * 3).toFixed(1).replace('.', ',')}` : 'Ø –', sub: `beste ${Math.max(0, ...e)} · 180er ${e.filter((v) => v === 180).length}`, log: e.join(' · ') }),
  session: (week, e, spec) => e.length ? tag(week, spec, { darts: e.length * 3, points: sum(e), tries: 0, hits: 0, c180: e.filter((v) => v === 180).length }) : null,
});

const BOB = {
  id: 'bobs27', name: "Bob's 27", measures: 'doubles', input: 'buttons',
  desc: 'D1 bis D20 mit je 3 Darts. Treffer zählen doppelt, drei Fehlwürfe ziehen ab. Start 27, bei 0 oder weniger ist Schluss.',
  total: () => 20,
  options: () => [0, 1, 2, 3].map((v) => ({ v, label: String(v) })),
  score: (e) => e.reduce((s, h, i) => s + (h > 0 ? 2 * (i + 1) * h : -2 * (i + 1)), 27),
  prompt: (e) => ({ title: `Ziel: D${e.length + 1}`, hint: 'Wie viele der drei Darts haben das Doppel getroffen?' }),
  check: (v) => int(v, 0, 3, '0 bis 3 Treffer'),
  done(e) { return e.length >= 20 || BOB.score(e) <= 0; },
  summary: (e) => ({ main: `Punkte ${BOB.score(e)}`, sub: `Treffer ${sum(e)} von ${e.length * 3} Darts`, log: e.map((h, i) => `D${i + 1}:${h}`).join(' · ') }),
  session: (week, e, spec) => e.length ? tag(week, spec, { dblOnly: true, darts: e.length * 3, points: 0, tries: e.length * 3, hits: sum(e), c180: 0 }) : null,
};

// Dart für Dart: Treffer/Fehl, das Ziel rückt nach jedem Treffer weiter
const sequence = (id, name, desc, targets, measures, cap) => ({
  id, name, desc, measures, input: 'buttons',
  total: () => targets.length,
  options: () => [{ v: 1, label: 'Treffer' }, { v: 0, label: 'Fehl' }],
  prompt: (e) => ({ title: `Ziel: ${targets[Math.min(sum(e), targets.length - 1)]}`, hint: `Dart ${e.length + 1} von höchstens ${cap}. Treffer → nächstes Ziel.` }),
  check: (v) => int(v, 0, 1),
  done: (e) => sum(e) >= targets.length || e.length >= cap,
  summary: (e) => ({ main: sum(e) >= targets.length ? `Geschafft in ${e.length} Darts` : `${sum(e)} von ${targets.length} Zielen`, sub: `${e.length} Darts, Trefferquote ${e.length ? Math.round((sum(e) / e.length) * 100) : 0} %`, log: '' }),
  session: (week, e, spec) => e.length ? tag(week, spec, measures === 'doubles' ? { dblOnly: true, darts: e.length, points: 0, tries: e.length, hits: sum(e), c180: 0 } : { info: true, darts: e.length, points: 0, tries: 0, hits: 0, c180: 0 }) : null,
});
const NUMS = Array.from({ length: 20 }, (_, i) => String(i + 1)).concat('Bull');
const ATC = sequence('atc', 'Around the Clock', 'Wirf nacheinander die 1 bis 20 und das Bull (Single, Double und Triple zählen). Ziel: wenige Darts.', NUMS, 'none', 90);
const RTW = sequence('rtw', 'Round the World (Doppel)', 'Nacheinander D1 bis D20 und das Bull-Doppel, je ein Treffer weiter. Liefert Doppelquote (ohne Druck).', NUMS.map((n) => (n === 'Bull' ? 'D-Bull' : `D${n}`)), 'doubles', 90);

// Aufnahmen, die in den Matchkontext passen: Checkout-Übungen
const rangeOf = (r) => (r === '41-60' ? [41, 60] : r === '61-100' ? [61, 100] : [2, 170]);
function checkoutTarget(spec, e, p) {
  if (spec.kind === 'c121') return spec.state(e, p).cur;
  const [lo, hi] = rangeOf(p.range);
  const pool = CHECKABLE.filter((n) => n >= lo && n <= hi);
  return pool[createRng((p.seed ^ Math.imul(e.length + 1, 0x9e3779b1)) >>> 0).int(pool.length)];
}
const checkout = ({ id, name, desc, kind, rounds, maxDarts }) => {
  const spec = {
    id, name, desc, kind, measures: 'doubles', input: 'finish', maxDarts, total: () => rounds,
    // 121/81: nach Erfolg + 1; nach 3-Dart-Erfolg wird dieses Ergebnis die neue Basis, nach Misserfolg zurück zur Basis
    state(e, p) {
      let base = p.start, cur = p.start;
      for (const x of e) { if (x.d > 0) { if (x.d <= 3) base = cur; cur += 1; } else cur = base; }
      return { base, cur };
    },
    target: (e, p) => checkoutTarget(spec, e, p),
    prompt: (e, p) => ({ title: `Checkout ${checkoutTarget(spec, e, p)}`, hint: `Versuch ${e.length + 1} / ${rounds}, höchstens ${maxDarts} Darts, Abschluss auf Doppel.` }),
    check: (v) => {
      int(v?.d, 0, maxDarts, 'Darts 0 bis ' + maxDarts); int(v?.dt, 0, maxDarts, 'Doppel-Darts ungültig');
      if (v.d > 0 && (v.dt < 1 || v.dt > v.d)) throw new Error('Bei einem Checkout war mindestens ein Dart auf ein Doppel, höchstens so viele wie Darts');
    },
    done: (e) => e.length >= rounds,
    summary: (e, p) => ({ main: `${e.filter((x) => x.d > 0).length} von ${e.length} Checkouts`, sub: `Doppelquote ${sum(e.map((x) => x.dt)) ? Math.round((e.filter((x) => x.d > 0).length / sum(e.map((x) => x.dt))) * 100) : 0} % (${e.filter((x) => x.d > 0).length}/${sum(e.map((x) => x.dt))})`, log: e.map((x) => (x.d > 0 ? `✓${x.d}` : '✗')).join(' ') }),
    session: (week, e, sp) => (e.length ? tag(week, sp, { dblOnly: true, darts: sum(e.map((x) => (x.d > 0 ? x.d : maxDarts))), points: 0, tries: sum(e.map((x) => x.dt)), hits: e.filter((x) => x.d > 0).length, c180: 0 }) : null),
  };
  return spec;
};
const C121 = checkout({ id: 'c121', name: '9 Darts Double Out (121 / 81)', kind: 'c121', rounds: 10, maxDarts: 9, desc: 'Starte bei 121 (oder 81) und mache sie in 9 Darts aus. Erfolg: nächst höherer Wert, in 3 Darts: neue Basis. Misserfolg: zurück zur Basis. 10 Versuche.' });
const RCHECK = checkout({ id: 'rcheck', name: 'Random Checkout', kind: 'random', rounds: 10, maxDarts: 3, desc: 'Zufällige Checkouts, je 3 Darts, Abschluss auf Doppel. Bereich wählbar (alle, 41–60, 61–100 mit 6 Darts). 10 Versuche.' });

const R170 = {
  id: 'r170', name: '170 Checkout', measures: 'none', input: 'buttons', total: () => 10,
  desc: '10 Versuche auf das Big Fish: T20, T20, Bull. Zähle, wie viele der drei Darts auf die Route trafen.',
  options: () => [0, 1, 2, 3].map((v) => ({ v, label: v === 3 ? '3 (Finish)' : String(v) })),
  prompt: (e) => ({ title: `170, Versuch ${e.length + 1} / 10`, hint: 'Route: T20, T20, Bull. Treffer der Reihe nach zählen.' }),
  check: (v) => int(v, 0, 3),
  done: (e) => e.length >= 10,
  summary: (e) => ({ main: `${e.filter((v) => v === 3).length} Finishes`, sub: `Treffer auf der Route: ${sum(e)} von ${e.length * 3}`, log: e.join(' · ') }),
  session: (week, e, spec) => (e.length ? tag(week, spec, { info: true, darts: e.length * 3, points: 0, tries: 0, hits: 0, c180: 0 }) : null),
};

const AT_TARGETS = { T20: 'Triple 20', T19: 'Triple 19', D20: 'Doppel 20', D16: 'Doppel 16', Bull: 'Bull' };
export const AT_KEYS = Object.keys(AT_TARGETS);
const AT99 = {
  id: '99at', name: '99 Darts at XX', input: 'buttons', total: () => 33,
  desc: '33 Aufnahmen (99 Darts) auf ein festes Ziel. Zähle die Treffer je Aufnahme.',
  measures: 'doubles-if-double',
  options: () => [0, 1, 2, 3].map((v) => ({ v, label: String(v) })),
  prompt: (e, p) => ({ title: `${AT_TARGETS[p.target]}: Aufnahme ${e.length + 1} / 33`, hint: 'Wie viele der drei Darts trafen das Ziel?' }),
  check: (v) => int(v, 0, 3),
  done: (e) => e.length >= 33,
  summary: (e) => ({ main: `${sum(e)} Treffer in ${e.length * 3} Darts`, sub: `Quote ${e.length ? Math.round((sum(e) / (e.length * 3)) * 100) : 0} %`, log: '' }),
  session: (week, e, spec, p) => (e.length ? tag(week, spec, p.target.startsWith('D') ? { dblOnly: true, darts: e.length * 3, points: 0, tries: e.length * 3, hits: sum(e), c180: 0 } : { info: true, darts: e.length * 3, points: 0, tries: 0, hits: 0, c180: 0 }) : null),
};

// JDC Challenge: Shanghai 10–15 (18 Darts), Doppel 1–20 + Bull (21 Darts), Shanghai 15–20 (18 Darts); max. 3380 Punkte
const JDC_PLAN = [...[10, 11, 12, 13, 14, 15].map((n) => ({ part: 1, n })), ...NUMS.map((n) => ({ part: 2, n })), ...[15, 16, 17, 18, 19, 20].map((n) => ({ part: 3, n }))];
export const JDC_GRADES = [[850, 'Schwarz'], [700, 'Rot'], [600, 'Blau'], [450, 'Grün'], [300, 'Gelb'], [150, 'Lila'], [0, 'Weiß']];
const jdcPoints = (step, v) => {
  if (step.part === 2) return v ? (step.n === 'Bull' ? 100 : 50) : 0;
  return step.n * (v.s + 2 * v.d + 3 * v.t) + (v.s > 0 && v.d > 0 && v.t > 0 ? 100 : 0);
};
const JDC = {
  id: 'jdc', name: 'JDC Challenge', measures: 'doubles', total: () => JDC_PLAN.length,
  desc: 'Standardtest der Junior Darts Corporation: Shanghai 10–15, Doppel 1–20 und Bull, Shanghai 15–20 (57 Darts, max. 3380 Punkte).',
  inputFor: (e) => (JDC_PLAN[e.length]?.part === 2 ? 'buttons' : 'shanghai'),
  options: () => [{ v: 1, label: 'Treffer' }, { v: 0, label: 'Fehl' }],
  prompt: (e) => {
    const s = JDC_PLAN[e.length];
    if (!s) return { title: 'Fertig', hint: '' };
    return s.part === 2 ? { title: `Teil 2: ${s.n === 'Bull' ? 'Bull' : 'D' + s.n}`, hint: 'Ein Dart. Doppel 50 Punkte, Bull 100.' } : { title: `Teil ${s.part === 1 ? 1 : 3}: ${s.n}`, hint: 'Drei Darts auf die Zahl. Zähle Singles, Doubles, Triples. Alle drei Arten in einer Aufnahme: +100.' };
  },
  check: (v, e) => {
    const s = JDC_PLAN[e.length];
    if (s.part === 2) { int(v, 0, 1); return; }
    for (const k of ['s', 'd', 't']) int(v?.[k], 0, 3);
    if (v.s + v.d + v.t > 3) throw new Error('Höchstens 3 Darts');
  },
  done: (e) => e.length >= JDC_PLAN.length,
  score: (e) => e.reduce((s, v, i) => s + jdcPoints(JDC_PLAN[i], v), 0),
  summary: (e) => {
    const sc = JDC.score(e);
    return { main: `${sc} Punkte`, sub: `Stufe ${JDC_GRADES.find(([min]) => sc >= min)[1]} (Hochrechnung bis hierhin)`, log: '' };
  },
  session: (week, e, spec) => {
    const d = e.map((v, i) => (JDC_PLAN[i].part === 2 ? v : null)).filter((v) => v !== null);
    if (!e.length) return null;
    return d.length ? tag(week, spec, { dblOnly: true, darts: d.length, points: 0, tries: d.length, hits: sum(d), c180: 0 }) : tag(week, spec, { info: true, darts: e.length * 3, points: 0, tries: 0, hits: 0, c180: 0 });
  },
};

// Cricket Count Up: 20, 19, 18, 17, 16, 15, Bull, dann frei auf 15–20/Bull; gezählt werden Marks (Single 1, Double 2, Triple 3)
const CR_TARGETS = ['20', '19', '18', '17', '16', '15', 'Bull', 'Frei (15–20, Bull)'];
const CRICKET = {
  id: 'cricket', name: 'Cricket Count Up', measures: 'none', input: 'number', total: () => 8,
  desc: '8 Aufnahmen: 20, 19, 18, 17, 16, 15, Bull, zuletzt frei. Marks zählen (Single 1, Double 2, Triple 3).',
  prompt: (e) => ({ title: `${CR_TARGETS[e.length] ?? 'Fertig'}: Aufnahme ${e.length + 1} / 8`, hint: 'Marks der drei Darts eintippen (Bull: Single 1, Double 2).' }),
  range: (e) => ({ min: 0, max: e.length === 6 ? 6 : 9 }),
  check: (v, e) => int(v, 0, e.length === 6 ? 6 : 9, 'Zu viele Marks für diese Aufnahme'),
  done: (e) => e.length >= 8,
  summary: (e) => ({ main: `${sum(e)} Marks`, sub: `Ø ${e.length ? (sum(e) / e.length).toFixed(1).replace('.', ',') : '–'} je Aufnahme`, log: e.join(' · ') }),
  session: (week, e, spec) => (e.length ? tag(week, spec, { info: true, darts: e.length * 3, points: 0, tries: 0, hits: 0, c180: 0 }) : null),
};

export const SPECS = {
  scoring: scoringLike('scoring', 'Scoring-Runde', 20, '20 Aufnahmen frei auf Scoring (meist T20). Liefert deinen Average.'),
  countup: scoringLike('countup', 'Count Up', 8, '8 Aufnahmen, die Punkte werden addiert. Liefert deinen Average.'),
  bobs27: BOB, atc: ATC, rtw: RTW, jdc: JDC, c121: C121, rcheck: RCHECK, r170: R170, '99at': AT99, cricket: CRICKET,
};

/** Auswahl im Menü: gleiche Übung mit festen Parametern. Gruppen: Scoring, Doppel und Checkout, Allround. */
export const CATALOG = [
  { key: 'scoring', spec: 'scoring', group: 'Scoring', label: 'Scoring-Runde', params: {} },
  { key: 'countup', spec: 'countup', group: 'Scoring', label: 'Count Up', params: {} },
  { key: '99-T20', spec: '99at', group: 'Scoring', label: '99 Darts auf T20', params: { target: 'T20' } },
  { key: '99-T19', spec: '99at', group: 'Scoring', label: '99 Darts auf T19', params: { target: 'T19' } },
  { key: 'bobs27', spec: 'bobs27', group: 'Doppel und Checkout', label: "Bob's 27", params: {} },
  { key: 'rtw', spec: 'rtw', group: 'Doppel und Checkout', label: 'Round the World (Doppel)', params: {} },
  { key: '99-D20', spec: '99at', group: 'Doppel und Checkout', label: '99 Darts auf D20', params: { target: 'D20' } },
  { key: '99-D16', spec: '99at', group: 'Doppel und Checkout', label: '99 Darts auf D16', params: { target: 'D16' } },
  { key: 'c121', spec: 'c121', group: 'Doppel und Checkout', label: '9 Darts Double Out (121)', params: { start: 121 } },
  { key: 'c81', spec: 'c121', group: 'Doppel und Checkout', label: '9 Darts Double Out (81)', params: { start: 81 } },
  { key: 'rcheck', spec: 'rcheck', group: 'Doppel und Checkout', label: 'Random Checkout', params: { range: 'all' } },
  { key: 'c4160', spec: 'rcheck', group: 'Doppel und Checkout', label: 'Checkout 41–60', params: { range: '41-60' } },
  { key: 'catch40', spec: 'rcheck', group: 'Doppel und Checkout', label: 'Catch 40 (61–100, 6 Darts)', params: { range: '61-100', darts: 6 } },
  { key: 'r170', spec: 'r170', group: 'Doppel und Checkout', label: '170 Checkout', params: {} },
  { key: 'atc', spec: 'atc', group: 'Allround', label: 'Around the Clock', params: {} },
  { key: '99-Bull', spec: '99at', group: 'Allround', label: '99 Darts aufs Bull', params: { target: 'Bull' } },
  { key: 'cricket', spec: 'cricket', group: 'Allround', label: 'Cricket Count Up', params: {} },
  { key: 'jdc', spec: 'jdc', group: 'Allround', label: 'JDC Challenge (Standardtest)', params: {} },
];

// ---- Zustand ----------------------------------------------------------------------------------

const CATCH40 = checkout({ id: 'rcheck', name: 'Catch 40', kind: 'random', rounds: 10, maxDarts: 6, desc: 'Checkouts von 61 bis 100 in höchstens 6 Darts, Abschluss auf Doppel. 10 Versuche.' });
export function startDrill(key, { seed = 1 } = {}) {
  const c = CATALOG.find((x) => x.key === key);
  if (!c) throw new Error('Unbekannte Übung');
  return { id: c.spec, key, params: { ...c.params, seed: seed >>> 0 }, entries: [] };
}
export const specFor = (st) => (st.id === 'rcheck' && st.params.darts === 6 ? CATCH40 : SPECS[st.id]);
export const drillDone = (st) => specFor(st).done(st.entries, st.params);
export const drillPrompt = (st) => specFor(st).prompt(st.entries, st.params);
export const drillSummary = (st) => specFor(st).summary(st.entries, st.params);
export function drillAdd(st, value) {
  const sp = specFor(st);
  if (sp.done(st.entries, st.params)) throw new Error('Übung ist beendet');
  sp.check(value, st.entries, st.params);
  return { ...st, entries: [...st.entries, value] };
}
export const drillUndo = (st) => ({ ...st, entries: st.entries.slice(0, -1) });
/** Eingabeart für den nächsten Schritt: 'number' | 'buttons' | 'finish' | 'shanghai'. */
export const drillInput = (st) => { const sp = specFor(st); return sp.inputFor ? sp.inputFor(st.entries) : sp.input; };
/** Sitzung fürs Protokoll oder null, wenn nichts eingetragen ist. */
export function drillSession(week, st) {
  const sp = specFor(st);
  return sp.session(week, st.entries, sp, st.params);
}

/** Wirkung auf die Werte: 'avg' | 'doubles' | 'none' (für die Anzeige im Menü). */
export function measureOf(entry) {
  const sp = SPECS[entry.spec];
  if (entry.spec === '99at') return entry.params.target.startsWith('D') ? 'doubles' : 'none';
  return sp.measures;
}
