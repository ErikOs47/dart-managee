// Dartscheibe als SVG (Koordinaten in mm wie in core/board.js, Ursprung = Bull).
import { SEGMENTS, R } from '../core/board.js';

const pt = (r, deg) => { const a = (deg * Math.PI) / 180; return [(r * Math.sin(a)).toFixed(3), (-r * Math.cos(a)).toFixed(3)]; };
function sector(r1, r2, a1, a2) {
  const [x1, y1] = pt(r2, a1), [x2, y2] = pt(r2, a2), [x3, y3] = pt(r1, a2), [x4, y4] = pt(r1, a1);
  return `M${x1} ${y1}A${r2} ${r2} 0 0 1 ${x2} ${y2}L${x3} ${y3}A${r1} ${r1} 0 0 0 ${x4} ${y4}Z`;
}

export const VIEW = 205;

// Darstellung zum Antippen: radial verzerrt, damit Triple- und Doppelring breiter sind (echt 8 mm von 170 mm).
// Treffer werden über fromDisplay in echte Millimeter zurückgerechnet, die Wertung bleibt exakt.
const RR = [0, R.bull, R.outerBull, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut, 400];
const DR = [0, 12, 27, 84, 118, 148, 186, 416];
const lerp = (v, from, to) => {
  let i = 1;
  while (i < from.length - 1 && v > from[i]) i++;
  return to[i - 1] + ((v - from[i - 1]) / (from[i] - from[i - 1])) * (to[i] - to[i - 1]);
};
const D = (r) => lerp(r, RR, DR);
const scalePt = (p, f) => { const r = Math.hypot(p.x, p.y); if (r === 0) return { x: 0, y: 0 }; const k = f(r) / r; return { x: p.x * k, y: p.y * k }; };
/** Echte Scheibenkoordinaten (mm) → Darstellung. */
export const toDisplay = (p) => scalePt(p, D);
/** Darstellung → echte Scheibenkoordinaten (mm). */
export const fromDisplay = (p) => scalePt(p, (d) => lerp(d, DR, RR));

export function boardSvg() {
  const parts = [];
  parts.push(`<circle r="${VIEW}" fill="#0a0912"/>`);
  SEGMENTS.forEach((n, i) => {
    const a1 = i * 18 - 9, a2 = i * 18 + 9, dark = i % 2 === 0;
    const single = dark ? '#15131f' : '#f1e9cf';
    const ring = dark ? '#ec2b4f' : '#10b569';
    parts.push(`<path d="${sector(D(R.outerBull), D(R.tripleIn), a1, a2)}" fill="${single}"/>`);
    parts.push(`<path d="${sector(D(R.tripleIn), D(R.tripleOut), a1, a2)}" fill="${ring}"/>`);
    parts.push(`<path d="${sector(D(R.tripleOut), D(R.doubleIn), a1, a2)}" fill="${single}"/>`);
    parts.push(`<path d="${sector(D(R.doubleIn), D(R.doubleOut), a1, a2)}" fill="${ring}"/>`);
    const [tx, ty] = pt(196, i * 18);
    parts.push(`<text x="${tx}" y="${ty}" class="bnum" text-anchor="middle" dominant-baseline="central">${n}</text>`);
  });
  // Drahtgitter
  const wires = [];
  for (const r of [R.outerBull, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) wires.push(`<circle r="${D(r)}" fill="none" stroke="#9aa3ad" stroke-width="0.7"/>`);
  for (let i = 0; i < 20; i++) { const [x1, y1] = pt(D(R.outerBull), i * 18 + 9), [x2, y2] = pt(D(R.doubleOut), i * 18 + 9); wires.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9aa3ad" stroke-width="0.6"/>`); }
  parts.push(...wires);
  parts.push(`<circle r="${D(R.outerBull)}" fill="#10b569" stroke="#9aa3ad" stroke-width="0.7"/>`);
  parts.push(`<circle r="${D(R.bull)}" fill="#ec2b4f" stroke="#9aa3ad" stroke-width="0.7"/>`);
  return `<svg id="board" viewBox="${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}" role="img" aria-label="Dartscheibe – klicke, um dein Ziel zu wählen">
    ${parts.join('')}
    <g id="layer-prev"></g><g id="layer-aim"></g><g id="layer-darts"></g>
  </svg>`;
}

/** Bildschirmposition → Scheibenkoordinaten (mm). */
export function toBoard(svg, ev) {
  const p = svg.createSVGPoint();
  p.x = ev.clientX; p.y = ev.clientY;
  const q = p.matrixTransform(svg.getScreenCTM().inverse());
  return { x: q.x, y: q.y };
}
