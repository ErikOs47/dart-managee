// Kamera-Erkennung (reine Logik, ohne DOM): Kalibrierung, Entzerrung und Dart-Suche per Bilddifferenz.
//
// Aufbau: Das Handy steht fest auf dem Stativ und filmt die Scheibe. Der Spieler tippt einmal vier Kalibrierpunkte
// an (Draht zwischen 20/1, 6/10, 3/19, 11/14 am äußeren Doppelrand). Daraus entsteht eine Homographie Bild → Scheibe.
// Nach jedem Wurf wird das Bild auf die Scheibenebene entzerrt (1 Pixel = 1 mm), mit dem Bild davor verglichen, und
// die Spitze des neuen Darts wird geschätzt. Alles hier arbeitet auf Graustufen-Feldern { data, w, h }.
//
// Grenzen (ehrlich): Die Spitze liegt im Bild verdeckt hinter Schaft und Flight. Die Schätzung nutzt, dass Punkte
// über der Scheibe im entzerrten Bild von der Kameramitte („Nadir“) weg verschmiert werden; die Spitze ist dann das
// Ende des Fleckens, das der Kameramitte am nächsten liegt. Das ist eine Heuristik, an echten Bildern ungemessen.
import { R, hitAt } from './board.js';

const DEG = Math.PI / 180;

/** Kalibrierpunkte (Scheibenkoordinaten mm, x rechts, y unten): äußerer Doppelrand an den Drähten 20/1, 6/10, 3/19, 11/14. */
export const CALIB = [
  { name: '20 | 1', angle: 9 },
  { name: '6 | 10', angle: 99 },
  { name: '3 | 19', angle: 189 },
  { name: '11 | 14', angle: 279 },
].map((p) => ({ ...p, x: R.doubleOut * Math.sin(p.angle * DEG), y: -R.doubleOut * Math.cos(p.angle * DEG) }));

export const RECT_SIZE = 400; // Kantenlänge des entzerrten Bildes in Pixeln
export const RECT_MM = 200;   // Halbe Kantenlänge in mm (Bild deckt −200…200 mm ab, 1 Pixel = 1 mm)

// ---- Homographie ---------------------------------------------------------------------------

/** Löst A·x = b (n×n) per Gauß mit Spaltenpivotsuche; null bei Singularität. */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Homographie (3×3, zeilenweise als 9 Zahlen) mit dst ≈ H·src aus vier Punktpaaren; null bei entarteter Lage. */
export function homography(src, dst) {
  if (src.length !== 4 || dst.length !== 4) throw new Error('Vier Punktpaare nötig');
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

export function invert3(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-14) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
}

/** Kalibrierung aus vier angetippten Bildpunkten (Reihenfolge wie CALIB). Gibt { toBoard, toImage } oder null zurück. */
export function calibrate(imagePoints) {
  const toBoard = homography(imagePoints, CALIB);
  if (!toBoard) return null;
  const toImage = invert3(toBoard);
  if (!toImage) return null;
  // Plausibilität: die Kalibrierpunkte müssen wieder auf sich selbst fallen und das Bild darf nicht gespiegelt sein
  const ok = CALIB.every((c, i) => { const p = applyH(toBoard, imagePoints[i].x, imagePoints[i].y); return Math.hypot(p.x - c.x, p.y - c.y) < 0.5; });
  return ok ? { toBoard, toImage } : null;
}

// ---- Entzerrung ----------------------------------------------------------------------------

/** Bildposition (Pixel im entzerrten Bild) ↔ Scheibenkoordinate (mm). */
export const rectToBoard = (u, v) => ({ x: ((u + 0.5) / RECT_SIZE) * 2 * RECT_MM - RECT_MM, y: ((v + 0.5) / RECT_SIZE) * 2 * RECT_MM - RECT_MM });
export const boardToRect = (x, y) => ({ u: ((x + RECT_MM) / (2 * RECT_MM)) * RECT_SIZE - 0.5, v: ((y + RECT_MM) / (2 * RECT_MM)) * RECT_SIZE - 0.5 });

/** Entzerrt ein Graustufenbild { data, w, h } auf die Scheibenebene (bilinear). Außerhalb des Bildes: 0. */
export function rectify(img, toImage) {
  const out = new Float32Array(RECT_SIZE * RECT_SIZE);
  for (let v = 0; v < RECT_SIZE; v++) {
    for (let u = 0; u < RECT_SIZE; u++) {
      const b = rectToBoard(u, v);
      const p = applyH(toImage, b.x, b.y);
      const x0 = Math.floor(p.x), y0 = Math.floor(p.y);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= img.w || y0 + 1 >= img.h) continue;
      const fx = p.x - x0, fy = p.y - y0;
      const i = y0 * img.w + x0;
      out[v * RECT_SIZE + u] = img.data[i] * (1 - fx) * (1 - fy) + img.data[i + 1] * fx * (1 - fy) + img.data[i + img.w] * (1 - fx) * fy + img.data[i + img.w + 1] * fx * fy;
    }
  }
  return { data: out, w: RECT_SIZE, h: RECT_SIZE };
}

// ---- Dart suchen ---------------------------------------------------------------------------

export const DETECT = {
  threshold: 28,      // Grauwert-Differenz, ab der ein Pixel als verändert gilt
  radius: 188,        // nur innerhalb dieses Radius (mm) suchen: Scheibe plus etwas Rand
  minArea: 60,        // kleinere Flecken sind Rauschen
  maxArea: 9000,      // größere Flecken sind Hand/Arm oder Beleuchtungswechsel
  tipBand: 7,         // mm: Pixel bis so weit hinter dem nächsten Punkt zur Kameramitte zählen zur Spitze
};

/** Mittlere absolute Änderung zwischen zwei entzerrten Bildern auf der Scheibe (für „ist wieder Ruhe im Bild?“). */
export function motion(a, b, radius = DETECT.radius) {
  let sum = 0, n = 0;
  for (let v = 0; v < RECT_SIZE; v += 2) {
    for (let u = 0; u < RECT_SIZE; u += 2) {
      const p = rectToBoard(u, v);
      if (Math.hypot(p.x, p.y) > radius) continue;
      sum += Math.abs(a.data[v * RECT_SIZE + u] - b.data[v * RECT_SIZE + u]);
      n++;
    }
  }
  return n ? sum / n : 0;
}

/** Anzahl Pixel auf der Scheibe, die sich zwischen zwei entzerrten Bildern merklich geändert haben. */
export function changedCount(a, b, { threshold = DETECT.threshold, radius = DETECT.radius } = {}) {
  let n = 0;
  for (let v = 0; v < RECT_SIZE; v += 2) {
    for (let u = 0; u < RECT_SIZE; u += 2) {
      const p = rectToBoard(u, v);
      if (Math.hypot(p.x, p.y) > radius) continue;
      if (Math.abs(a.data[v * RECT_SIZE + u] - b.data[v * RECT_SIZE + u]) > threshold) n += 4;
    }
  }
  return n;
}

/**
 * Sucht neue Darts zwischen zwei entzerrten Bildern (davor, danach), größter Fleck zuerst.
 * nadir = Punkt der Scheibenebene unter der Kameramitte (mm), Standard: Scheibenmitte.
 * Rückgabe: { darts: [{ x, y (mm), hit, area }], big, removed } mit big = ein Fleck war zu groß für einen Dart (Hand?).
 * Mit `empty` (Bild des leeren Bretts) zählen Flecken, an denen `after` dem leeren Brett gleicht, als entfernte Darts (`removed`).
 */
export function findDarts(before, after, nadir = { x: 0, y: 0 }, opt = {}, empty = null) {
  const o = { ...DETECT, ...opt };
  const N = RECT_SIZE;
  const mask = new Uint8Array(N * N);
  for (let v = 1; v < N - 1; v++) {
    for (let u = 1; u < N - 1; u++) {
      const p = rectToBoard(u, v);
      if (Math.hypot(p.x, p.y) > o.radius) continue;
      // 3×3-Mittel der Differenz glättet Sensorrauschen
      let s = 0;
      for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) { const i = (v + dv) * N + u + du; s += Math.abs(after.data[i] - before.data[i]); }
      if (s / 9 > o.threshold) mask[v * N + u] = 1;
    }
  }
  // zusammenhängende Flecken (4er-Nachbarschaft)
  const label = new Int32Array(N * N);
  const found = [];
  let big = false;
  const stack = [];
  let id = 0;
  for (let start = 0; start < N * N; start++) {
    if (!mask[start] || label[start]) continue;
    id++;
    const px = [];
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const i = stack.pop();
      px.push(i);
      const u = i % N, v = (i / N) | 0;
      if (u > 0 && mask[i - 1] && !label[i - 1]) { label[i - 1] = id; stack.push(i - 1); }
      if (u < N - 1 && mask[i + 1] && !label[i + 1]) { label[i + 1] = id; stack.push(i + 1); }
      if (v > 0 && mask[i - N] && !label[i - N]) { label[i - N] = id; stack.push(i - N); }
      if (v < N - 1 && mask[i + N] && !label[i + N]) { label[i + N] = id; stack.push(i + N); }
    }
    if (px.length > o.maxArea) { big = true; continue; }
    if (px.length >= o.minArea) found.push(px);
  }
  let removed = 0;
  const present = empty ? found.filter((px) => {
    let d = 0;
    for (const i of px) d += Math.abs(after.data[i] - empty.data[i]);
    const keep = d / px.length > o.threshold * 0.6;
    if (!keep) removed++;
    return keep;
  }) : found;
  present.sort((a, b) => b.length - a.length);
  const darts = present.map((px) => {
    // Spitze: Pixel nahe am Nadir (siehe Kopfkommentar)
    const pts = px.map((i) => rectToBoard(i % N, (i / N) | 0));
    const dist = pts.map((p) => Math.hypot(p.x - nadir.x, p.y - nadir.y));
    const dmin = Math.min(...dist);
    let sx = 0, sy = 0, n = 0;
    pts.forEach((p, k) => { if (dist[k] <= dmin + o.tipBand) { sx += p.x; sy += p.y; n++; } });
    const x = sx / n, y = sy / n;
    return { x, y, hit: hitAt(x, y), area: px.length };
  });
  return { darts, big, removed };
}

/** Der größte neue Fleck als Dart (oder null); `big: true`, wenn nur ein zu großer Fleck da ist. */
export function findDart(before, after, nadir, opt) {
  const r = findDarts(before, after, nadir, opt);
  if (r.darts.length) return { ...r.darts[0], big: false };
  return r.big ? { big: true, area: 0, x: 0, y: 0, hit: hitAt(1e9, 1e9) } : null;
}

/**
 * Ablaufsteuerung über Bildfolgen: wartet, bis es ruhig ist, und meldet dann neue Darts, Hand im Bild oder ein
 * freies Brett. `push(rect, nowMs)` gibt eine Liste von Ereignissen zurück:
 *   { type: 'dart', dart }   neuer Dart gefunden (Referenzbild wird dabei nachgeführt)
 *   { type: 'busy' }         großer Fleck (Hand/Arm) – wird neu geprüft, sobald wieder Ruhe ist
 *   { type: 'cleared' }      Darts wurden gezogen (oder das Licht hat sich stark geändert)
 */
export class Tracker {
  constructor({ nadir = { x: 0, y: 0 }, stableMs = 600, activity = 150, clearedPixels = 250 } = {}) {
    Object.assign(this, { nadir, stableMs, activity, clearedPixels });
    this.ref = null;
    this.empty = null;
    this.last = null;
    this.active = false;
    this.stillSince = null;
  }

  /** Neues Referenzbild (z. B. nach der Kalibrierung oder wenn das Brett leer ist). */
  reset(rect) { this.ref = rect; this.empty = rect; this.last = rect; this.active = false; this.stillSince = null; }

  push(rect, t) {
    if (!this.ref) { this.reset(rect); return []; }
    const c = changedCount(this.last, rect);
    this.last = rect;
    if (c > this.activity) { this.active = true; this.stillSince = null; return []; }
    if (!this.active) return [];
    this.stillSince ??= t;
    if (t - this.stillSince < this.stableMs) return [];
    this.active = false;
    const { darts, big, removed } = findDarts(this.ref, rect, this.nadir, {}, this.empty);
    if (big && !darts.length) { this.active = true; this.stillSince = null; return [{ type: 'busy' }]; }
    const moved = changedCount(this.ref, rect);
    this.ref = rect;
    if (darts.length) return darts.map((dart) => ({ type: 'dart', dart }));
    if (removed > 0 || moved > this.clearedPixels) { this.empty = rect; return [{ type: 'cleared' }]; }
    return [];
  }
}

/** Scheibenkoordinate aus einem Tipp im entzerrten Bild (Pixel). */
export const pointFromRect = (u, v) => { const b = rectToBoard(u, v); return { ...b, hit: hitAt(b.x, b.y) }; };
