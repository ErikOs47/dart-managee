// Kleines Liniendiagramm als SVG: eine Linie (Schätzwert) plus optionale Punkte (Einzelwerte).
// Eine Achse, dezentes Raster, direkte Beschriftung des letzten Wertes; Gewonnen/Verloren steht in der Punktform
// (gefüllt/hohl), nicht nur in der Farbe. Tooltips über <title> (auch für Tastatur/Screenreader lesbar).
import { esc } from './dom.js';

const W = 320, H = 150, PAD = { l: 46, r: 54, t: 10, b: 22 };

/**
 * points: [{ week, v }] Linie, dots: [{ week, v, won, label }] Einzelwerte, fmt: Zahl → Text, unit: Beschriftung der Y-Achse.
 */
export function lineChart({ points, dots = [], fmt = (v) => v.toFixed(1).replace('.', ','), title, minSpan = 0 }) {
  const all = [...points.map((p) => p.v), ...dots.map((d) => d.v)];
  if (points.length < 1 || all.length < 2) return `<p class="muted small">Noch zu wenig Daten für einen Verlauf.</p>`;
  const weeks = [...points.map((p) => p.week), ...dots.map((d) => d.week)];
  let x0 = Math.min(...weeks), x1 = Math.max(...weeks);
  if (x1 === x0) x1 = x0 + 1;
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.15 || Math.max(1, hi * 0.1);
  lo -= pad; hi += pad;
  // Mindestspanne der Achse: Rauschen darf nicht wie ein Trend aussehen
  if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  if (lo < 0) { hi -= lo; lo = 0; }
  const X = (w) => PAD.l + ((w - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const Y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const grid = [0, 0.5, 1].map((f) => { const v = lo + (hi - lo) * f; return `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#2a3441" stroke-width="1"/><text x="${PAD.l - 5}" y="${Y(v) + 3.5}" text-anchor="end" font-size="10" fill="#8b97a6">${esc(fmt(v))}</text>`; }).join('');
  const line = points.length > 1 ? `<polyline fill="none" stroke="#2ecc71" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${points.map((p) => `${X(p.week).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ')}"/>` : '';
  const dotEls = dots.map((d) => `<circle cx="${X(d.week).toFixed(1)}" cy="${Y(d.v).toFixed(1)}" r="3.5" ${d.won ? 'fill="#e8edf3"' : 'fill="#171d25"'} stroke="#e8edf3" stroke-width="1.5"><title>${esc(d.label ?? '')}</title></circle>`).join('');
  const last = points.at(-1);
  const lastEl = last ? `<circle cx="${X(last.week).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="4" fill="#2ecc71" stroke="#171d25" stroke-width="2"/><text x="${(X(last.week) + 7).toFixed(1)}" y="${(Y(last.v) + 4).toFixed(1)}" font-size="11" font-weight="700" fill="#e8edf3">${esc(fmt(last.v))}</text>` : '';
  const axis = `<text x="${PAD.l}" y="${H - 6}" font-size="10" fill="#8b97a6">Woche ${x0}</text><text x="${W - PAD.r}" y="${H - 6}" text-anchor="end" font-size="10" fill="#8b97a6">Woche ${x1}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${grid}${line}${dotEls}${lastEl}${axis}</svg>`;
}
