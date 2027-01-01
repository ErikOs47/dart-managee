// Dartscheibe als SVG (Koordinaten in mm wie in core/board.js, Ursprung = Bull).
import { SEGMENTS, R } from '../core/board.js';
import { esc } from './dom.js';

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

// Farben mit Licht von oben links: je Fläche ein Verlauf über die ganze Scheibe (userSpaceOnUse), dazu Glanz und Randschatten
const FILLS = { dark: ['#34383f', '#1a1d22', '#0c0e11'], light: ['#fff6da', '#eadcb0', '#b9a673'], red: ['#ff5a7d', '#e3244c', '#8d0f2b'], green: ['#3df0a0', '#0fae66', '#04603a'] };
const grads = Object.entries(FILLS).map(([k, [c1, c2, c3]]) => `<radialGradient id="g-${k}" gradientUnits="userSpaceOnUse" cx="-70" cy="-90" r="330"><stop offset="0" stop-color="${c1}"/><stop offset=".5" stop-color="${c2}"/><stop offset="1" stop-color="${c3}"/></radialGradient>`).join('');
const DEFS = `<defs>${grads}
  <linearGradient id="g-rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5c636e"/><stop offset=".35" stop-color="#1c1f25"/><stop offset=".7" stop-color="#0a0b0e"/><stop offset="1" stop-color="#3a3f48"/></linearGradient>
  <radialGradient id="g-face" cx=".4" cy=".34" r=".75"><stop offset="0" stop-color="#23262d"/><stop offset="1" stop-color="#08090b"/></radialGradient>
  <radialGradient id="g-gloss" gradientUnits="userSpaceOnUse" cx="-66" cy="-96" r="190"><stop offset="0" stop-color="#fff" stop-opacity=".26"/><stop offset=".55" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <radialGradient id="g-edge" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="188"><stop offset=".8" stop-opacity="0"/><stop offset="1" stop-opacity=".45"/></radialGradient>
  <linearGradient id="g-barrel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f7f9fc"/><stop offset=".45" stop-color="#9aa4b2"/><stop offset="1" stop-color="#454c57"/></linearGradient>
  <linearGradient id="g-flight" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9ffd0"/><stop offset=".5" stop-color="#2dff8a"/><stop offset="1" stop-color="#078a45"/></linearGradient>
</defs>`;

export function boardSvg(label = 'Dartscheibe: Tippe dorthin, wo dein Dart steckt') {
  const parts = [`<circle r="${VIEW - 1}" fill="url(#g-rim)"/><circle r="${VIEW - 5}" fill="url(#g-face)"/>`];
  SEGMENTS.forEach((n, i) => {
    const a1 = i * 18 - 9, a2 = i * 18 + 9, dark = i % 2 === 0;
    const single = `url(#g-${dark ? 'dark' : 'light'})`;
    const ring = `url(#g-${dark ? 'red' : 'green'})`;
    parts.push(`<path d="${sector(D(R.outerBull), D(R.tripleIn), a1, a2)}" fill="${single}"/>`);
    parts.push(`<path d="${sector(D(R.tripleIn), D(R.tripleOut), a1, a2)}" fill="${ring}"/>`);
    parts.push(`<path d="${sector(D(R.tripleOut), D(R.doubleIn), a1, a2)}" fill="${single}"/>`);
    parts.push(`<path d="${sector(D(R.doubleIn), D(R.doubleOut), a1, a2)}" fill="${ring}"/>`);
    const [tx, ty] = pt(193, i * 18);
    parts.push(`<text x="${tx}" y="${ty}" class="bnum" text-anchor="middle" dominant-baseline="central">${n}</text>`);
  });
  parts.push(`<circle r="${D(R.doubleOut)}" fill="url(#g-edge)"/>`);
  // Drähte: Schatten nach unten rechts, darüber der helle Draht
  const wires = [];
  for (const r of [R.outerBull, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) wires.push(`<circle r="${D(r)}"/>`);
  for (let i = 0; i < 20; i++) { const [x1, y1] = pt(D(R.outerBull), i * 18 + 9), [x2, y2] = pt(D(R.doubleOut), i * 18 + 9); wires.push(`<path d="M${x1} ${y1}L${x2} ${y2}"/>`); }
  const net = (extra) => `<g fill="none" ${extra}>${wires.join('')}</g>`;
  parts.push(net('stroke="#000" stroke-opacity=".55" stroke-width="1.3" transform="translate(.9 1.2)"'), net('stroke="#d3dae4" stroke-width=".8"'));
  parts.push(`<circle r="${D(R.outerBull) + 1}" cx=".9" cy="1.2" fill="#000" fill-opacity=".45"/><circle r="${D(R.outerBull)}" fill="url(#g-green)" stroke="#d3dae4" stroke-width=".9"/>`);
  parts.push(`<circle r="${D(R.bull)}" fill="url(#g-red)" stroke="#d3dae4" stroke-width=".9"/>`);
  parts.push(`<circle r="${D(R.doubleOut)}" fill="url(#g-gloss)"/>`);
  return `<svg id="board" viewBox="${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}" role="img" aria-label="${esc(label)}">
    ${DEFS}${parts.join('')}
    <g id="layer-way"></g><g id="layer-darts"></g><g id="layer-aim"></g>
  </svg>`;
}

/** Steckender Dart: die Spitze sitzt genau auf dem Punkt (Darstellungskoordinaten), Schaft und Flight ragen nach unten rechts. */
export function dartSvg({ x, y }, fresh = false) {
  return `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})"><g class="stuck ${fresh ? 'fresh' : ''}">
    <path d="M1 1L22 40" stroke="#000" stroke-opacity=".38" stroke-width="5" stroke-linecap="round" transform="translate(5 1)"/>
    <g transform="rotate(-24)">
      <path d="M0 0V9" stroke="#eef2f7" stroke-width="1.5" stroke-linecap="round"/>
      <rect x="-2.6" y="8" width="5.2" height="15" rx="2.2" fill="url(#g-barrel)"/>
      <path d="M-2.6 12h5.2M-2.6 15h5.2M-2.6 18h5.2" stroke="#2a2f37" stroke-opacity=".6" stroke-width=".8"/>
      <path d="M0 23V31" stroke="#11141a" stroke-width="2.4"/>
      <path d="M0 28L-8 35V44L0 41L8 44V35Z" fill="url(#g-flight)" stroke="#04351c" stroke-width=".7" stroke-linejoin="round"/>
      <path d="M0 28V41" stroke="#04351c" stroke-width=".9"/>
    </g>
    <circle r="2.1" fill="#fff" stroke="#000" stroke-opacity=".6" stroke-width=".7"/></g></g>`;
}

/** Zielfeld des Finish-Wegs auf der Scheibe hervorheben (Spec aus core/targets.js). */
export function wayTargetSvg(spec) {
  if (spec.kind === 'B') return `<circle r="${D(R.bull)}" class="wayfield"/>`;
  if (spec.kind === 'OB') return `<circle r="${(D(R.bull) + D(R.outerBull)) / 2}" class="wayfield ring" stroke-width="${D(R.outerBull) - D(R.bull)}"/>`;
  const a = SEGMENTS.indexOf(spec.n) * 18;
  const [r1, r2] = { T: [R.tripleIn, R.tripleOut], D: [R.doubleIn, R.doubleOut], S: [R.tripleOut, R.doubleIn] }[spec.kind];
  return `<path d="${sector(D(r1), D(r2), a - 9, a + 9)}" class="wayfield"/>`;
}

/** Bildschirmposition → Scheibenkoordinaten (mm). */
export function toBoard(svg, ev) {
  const p = svg.createSVGPoint();
  p.x = ev.clientX; p.y = ev.clientY;
  const q = p.matrixTransform(svg.getScreenCTM().inverse());
  return { x: q.x, y: q.y };
}
