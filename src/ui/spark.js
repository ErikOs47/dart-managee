// Kleine Diagramme für den Fortschritt: Sparkline (Karte) und Verlaufsdiagramm (Detailseite). Farbe über CSS (--c).
import { esc } from './dom.js';
import { formatMetric } from '../core/progress.js';
import { weekTag } from '../core/gamecal.js';

/** Sparkline: Linie (Verhältnisse) oder Balken (Summen), ohne Achsen. */
export function spark(points, kind) {
  const W = 120, H = 44;
  if (points.length < 1) return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><line x1="0" x2="${W}" y1="${H - 4}" y2="${H - 4}" class="sp-base"/></svg>`;
  const vals = points.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (kind === 'bar') lo = 0;
  if (hi === lo) { hi += 1; lo -= kind === 'bar' ? 0 : 1; }
  const weeks = points.map((p) => p.week);
  const x0 = Math.min(...weeks), x1 = Math.max(...weeks) || 1;
  const X = (w) => (x1 === x0 ? W / 2 : 4 + ((w - x0) / (x1 - x0)) * (W - 8));
  const Y = (v) => 4 + (1 - (v - lo) / (hi - lo)) * (H - 8);
  if (kind === 'bar') {
    const bw = Math.max(3, Math.min(10, (W - 8) / Math.max(points.length, 1) - 2));
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true">${points.map((p) => `<rect x="${(X(p.week) - bw / 2).toFixed(1)}" y="${Y(p.v).toFixed(1)}" width="${bw}" height="${(H - 4 - Y(p.v)).toFixed(1)}" rx="1.5" class="sp-bar"/>`).join('')}<line x1="0" x2="${W}" y1="${H - 4}" y2="${H - 4}" class="sp-base"/></svg>`;
  }
  const d = points.map((p) => `${X(p.week).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const last = points.at(-1);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true">${points.length > 1 ? `<polyline points="${d}" class="sp-line"/>` : ''}<circle cx="${X(last.week).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="3" class="sp-dot"/></svg>`;
}

/** Verlaufsdiagramm: Y-Achse links mit drei Hilfslinien, Wochen unten, letzter Wert direkt beschriftet. */
export function trend(points, metric, title) {
  const W = 340, H = 190, P = { l: 38, r: 14, t: 14, b: 26 };
  if (points.length < 1) return `<p class="empty">Noch keine Daten in diesem Zeitraum.</p>`;
  const vals = points.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (metric.kind === 'bar') lo = 0;
  else { const pad = Math.max((hi - lo) * 0.2, (metric.minSpan ?? 2) / 2); const mid = (hi + lo) / 2; lo = Math.min(lo - pad * 0.3, mid - (metric.minSpan ?? 2) / 2); hi = Math.max(hi + pad * 0.3, mid + (metric.minSpan ?? 2) / 2); }
  if (hi === lo) hi = lo + 1;
  const weeks = points.map((p) => p.week);
  const x0 = Math.min(...weeks), x1 = Math.max(...weeks);
  const X = (w) => (x1 === x0 ? (P.l + W - P.r) / 2 : P.l + ((w - x0) / (x1 - x0)) * (W - P.l - P.r));
  const Y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (H - P.t - P.b);
  const f = (v) => formatMetric({ digits: metric.digits }, v);
  const grid = [0, 0.5, 1].map((t) => { const v = lo + (hi - lo) * t; return `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="tr-grid"/><text x="${P.l - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" class="tr-ax">${esc(f(v))}</text>`; }).join('');
  let body;
  if (metric.kind === 'bar') {
    const bw = Math.max(4, Math.min(18, (W - P.l - P.r) / Math.max(points.length, 1) - 3));
    body = points.map((p) => `<rect x="${(X(p.week) - bw / 2).toFixed(1)}" y="${Y(p.v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(Y(lo) - Y(p.v)).toFixed(1)}" rx="2" class="tr-bar"><title>${weekTag(p.week)}: ${esc(f(p.v))}</title></rect>`).join('');
  } else {
    const d = points.map((p) => `${X(p.week).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
    const last = points.at(-1);
    body = `${points.length > 1 ? `<polyline points="${d}" class="tr-line"/>` : ''}${points.map((p) => `<circle cx="${X(p.week).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3.2" class="tr-dot"><title>${weekTag(p.week)}: ${esc(f(p.v))}</title></circle>`).join('')}<circle cx="${X(last.week).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="5" class="tr-last"/>`;
  }
  const axis = `<text x="${P.l}" y="${H - 7}" class="tr-ax">${weekTag(x0)}</text>${x1 === x0 ? '' : `<text x="${W - P.r}" y="${H - 7}" text-anchor="end" class="tr-ax">${weekTag(x1)}</text>`}`;
  return `<svg class="trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${grid}${body}${axis}</svg>`;
}
