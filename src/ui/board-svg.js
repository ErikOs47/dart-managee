// Dartscheibe als SVG (Koordinaten in mm wie in core/board.js, Ursprung = Bull).
import { SEGMENTS, R } from '../core/board.js';

const pt = (r, deg) => { const a = (deg * Math.PI) / 180; return [(r * Math.sin(a)).toFixed(3), (-r * Math.cos(a)).toFixed(3)]; };
function sector(r1, r2, a1, a2) {
  const [x1, y1] = pt(r2, a1), [x2, y2] = pt(r2, a2), [x3, y3] = pt(r1, a2), [x4, y4] = pt(r1, a1);
  return `M${x1} ${y1}A${r2} ${r2} 0 0 1 ${x2} ${y2}L${x3} ${y3}A${r1} ${r1} 0 0 0 ${x4} ${y4}Z`;
}

export const VIEW = 205;

export function boardSvg() {
  const parts = [];
  parts.push(`<circle r="${R.doubleOut + 28}" fill="#0a0912"/>`);
  SEGMENTS.forEach((n, i) => {
    const a1 = i * 18 - 9, a2 = i * 18 + 9, dark = i % 2 === 0;
    const single = dark ? '#15131f' : '#f1e9cf';
    const ring = dark ? '#ec2b4f' : '#10b569';
    parts.push(`<path d="${sector(R.outerBull, R.tripleIn, a1, a2)}" fill="${single}"/>`);
    parts.push(`<path d="${sector(R.tripleIn, R.tripleOut, a1, a2)}" fill="${ring}"/>`);
    parts.push(`<path d="${sector(R.tripleOut, R.doubleIn, a1, a2)}" fill="${single}"/>`);
    parts.push(`<path d="${sector(R.doubleIn, R.doubleOut, a1, a2)}" fill="${ring}"/>`);
    const [tx, ty] = pt(R.doubleOut + 15, i * 18);
    parts.push(`<text x="${tx}" y="${ty}" class="bnum" text-anchor="middle" dominant-baseline="central">${n}</text>`);
  });
  // Drahtgitter
  const wires = [];
  for (const r of [R.outerBull, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) wires.push(`<circle r="${r}" fill="none" stroke="#9aa3ad" stroke-width="0.7"/>`);
  for (let i = 0; i < 20; i++) { const [x1, y1] = pt(R.outerBull, i * 18 + 9), [x2, y2] = pt(R.doubleOut, i * 18 + 9); wires.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9aa3ad" stroke-width="0.6"/>`); }
  parts.push(...wires);
  parts.push(`<circle r="${R.outerBull}" fill="#10b569" stroke="#9aa3ad" stroke-width="0.7"/>`);
  parts.push(`<circle r="${R.bull}" fill="#ec2b4f" stroke="#9aa3ad" stroke-width="0.7"/>`);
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
