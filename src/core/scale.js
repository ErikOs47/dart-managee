// Weltskalierung für den Real-Life-Modus: Wer echte Darts wirft, erreicht selten Profi-Niveau. Damit trotzdem der Weg vom
// Dorfklub bis zur WM spielbar bleibt, werden die Gegner nur in deinen eigenen Matches abgeschwächt (Scoring, Doppel, Finish).
// Die Welt selbst (KI gegen KI, Rangliste, Preisgelder) bleibt unverändert. Verbesserst du dich real, rückst du in der Welt nach oben.
//
// Abbildung je Wert: r' = base + k · (r − lo), nie über r, mindestens 5.
//   lo   = schwächster Bereich der Welt (5. Perzentil), der Gegner auf deinem Startniveau (base) entspricht
//   base = dein Wert nach der Testphase (bleibt fest, sonst würde sich dein Fortschritt aufheben)
//   k    = Stauchung: 1 = reale Welt, kleiner = Weltspitze liegt näher an dir
// Welt mit echten Profis (realworld.js): dort liegen Platz 1 und Platz 250 nur rund 15 Average-Punkte auseinander. Linear gestaucht
// wäre schon der Weg zur Tourkarte fast so schwer wie der WM-Titel. Deshalb wird jede Stärke zuerst nach ihrem Platz im Feld auf die
// Verteilung REF gelegt (Mittel aus 40 erfundenen Welten): Reihenfolge bleibt, die Stufen von der Dorfbühne bis zur Spitze sind gleichmäßig.
import { interp, AVG_TABLE } from './reallife.js';

export const SCALES = {
  dorf: { id: 'dorf', name: 'Dorfliga', k: 0.4, text: 'Die Weltspitze ist nur etwa 20 Ø-Punkte über deinem Start.' },
  standard: { id: 'standard', name: 'Standard', k: 0.55, text: 'Ausgewogen: die WM ist ein langer, aber möglicher Weg.' },
  ehrgeizig: { id: 'ehrgeizig', name: 'Ehrgeizig', k: 0.75, text: 'Die Spitze ist deutlich stärker, Titel sind selten.' },
  echt: { id: 'echt', name: 'Echte Welt', k: 1, text: 'Keine Anpassung, die Gegner spielen wie in der Realität.' },
};
export const DEFAULT_SCALE = 'standard';

const ATTRS = ['scoring', 'doubles', 'checkout'];
const REV_AVG = AVG_TABLE.map(([avg, r]) => [r, avg]);
/** Rating → Match-Average (Umkehrung der Kalibrierung). */
export const avgFromRating = (r) => interp(REV_AVG, r);

function percentile(values, f) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(f * (s.length - 1))))];
}

const REF = [[1, 95], [4, 90.8], [16, 85.7], [32, 82.4], [64, 78.1], [128, 72.4], [256, 63.4], [384, 51.7], [480, 24.7]];
const curves = new WeakMap();
/** Stützpunkte je Attribut: [Wert in der Welt, Bezugswert]; null in Welten ohne echte Profis. */
export function worldCurve(world) {
  if (!world?.real) return null;
  let c = curves.get(world.players);
  if (!c) {
    c = {};
    const others = world.players.filter((p) => !p.human);
    for (const a of ATTRS) {
      const v = others.map((p) => p.ratings[a]).sort((x, y) => y - x);
      const pts = [];
      for (const [rank, ref] of [...REF].reverse()) {
        const r = v[Math.min(v.length, Math.round((rank * v.length) / 480) || 1) - 1];
        if (!pts.length || r > pts.at(-1)[0] + 0.01) pts.push([r, ref]); else pts.at(-1)[1] = ref;
      }
      c[a] = pts;
    }
    curves.set(world.players, c);
  }
  return c;
}
/** Skalierung samt Bezugskurve der aktuellen Welt (nur zum Rechnen, nicht zum Speichern). */
export const withCurve = (scale, world) => { const curve = scale && worldCurve(world); return curve ? { ...scale, curve } : scale; };
const refOf = (curve, attr, r) => (curve?.[attr]?.length > 1 ? interp(curve[attr], r) : r);

/** Legt die Skalierung fest (einmalig nach der Testphase): Ankerwerte aus Welt und eigenen Werten. */
export function makeScale(world, ratings, id = DEFAULT_SCALE) {
  const others = world.players.filter((p) => !p.human);
  const lo = {};
  const base = {};
  for (const a of ATTRS) {
    lo[a] = refOf(worldCurve(world), a, percentile(others.map((p) => p.ratings[a]), 0.05));
    base[a] = ratings[a];
  }
  return { id, lo, base };
}

export const scaleK = (scale) => SCALES[scale?.id]?.k ?? 1;

/** Skalierter Wert eines Gegners (Rating 0–100). */
export function scaleRating(scale, attr, r) {
  const k = scaleK(scale);
  if (!scale || k >= 1 || scale.lo?.[attr] == null) return r;
  const v = scale.base[attr] + k * (refOf(scale.curve, attr, r) - scale.lo[attr]);
  return Math.max(5, Math.min(r, v));
}

/** Matchspieler (Format der Matchengine) mit skalierten Fähigkeiten; Konstanz, Mental usw. bleiben. */
export function scaleOpponent(mp, scale) {
  if (!scale || scaleK(scale) >= 1) return mp;
  const ratings = { ...mp.ratings };
  for (const a of ATTRS) if (ratings[a] != null) ratings[a] = Math.round(scaleRating(scale, a, ratings[a]) * 10) / 10;
  return { ...mp, ratings, scaled: true };
}

/** Wie stark wirkt die Welt für dich? Match-Average der Weltspitze (Scoring-Maximum) und des Feldrands. */
export function scaleSummary(world, plain) {
  const scale = withCurve(plain, world);
  const others = world.players.filter((p) => !p.human);
  const sc = others.map((p) => p.ratings.scoring);
  const top = Math.max(...sc);
  const low = percentile(sc, 0.05);
  const median = percentile(sc, 0.5);
  const avgOf = (r) => avgFromRating(scaleRating(scale, 'scoring', r));
  return { top: avgOf(top), median: avgOf(median), low: avgOf(low), realTop: avgFromRating(top) };
}
