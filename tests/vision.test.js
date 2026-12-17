import { describe, it, expect } from 'vitest';
import { CALIB, homography, applyH, invert3, calibrate, rectify, findDart, findDarts, Tracker, changedCount, motion, RECT_SIZE, rectToBoard, boardToRect, DETECT } from '../src/core/vision.js';
import { hitAt } from '../src/core/board.js';

// Künstliche Kamera: Scheibe (mm) → Bild (Pixel) mit Perspektive
const W = 800, H = 800;
const Hf = homography(
  [{ x: -170, y: -170 }, { x: 170, y: -170 }, { x: 170, y: 170 }, { x: -170, y: 170 }],
  [{ x: 150, y: 120 }, { x: 640, y: 100 }, { x: 690, y: 700 }, { x: 110, y: 680 }],
);
const Hinv = invert3(Hf);

function render(darts = []) {
  const data = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const b = applyH(Hinv, x, y);
    // glattes Muster auf der Scheibenebene (Ringe + Speichen), Helligkeit 80–180
    const r = Math.hypot(b.x, b.y);
    const a = Math.atan2(b.y, b.x);
    data[y * W + x] = 130 + 40 * Math.sin(r / 9) * Math.cos(a * 10);
  }
  for (const d of darts) {
    const t = applyH(Hf, d.x, d.y);
    const dir = { x: t.x - W / 2, y: t.y - H / 2 };
    const len = Math.hypot(dir.x, dir.y) || 1;
    dir.x /= len; dir.y /= len;
    for (let s = 0; s <= 70; s += 0.5) { // Dart ragt von der Spitze Richtung Kamera aus der Scheibe
      const cx = t.x + dir.x * s, cy = t.y + dir.y * s;
      const rad = 5 + s * 0.12; // Schaft dünn, Flight breiter
      for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const xx = Math.round(cx + dx), yy = Math.round(cy + dy);
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) data[yy * W + xx] = 20;
      }
    }
  }
  return { data, w: W, h: H };
}

describe('Homographie', () => {
  it('bildet die vier Punkte exakt ab und lässt sich umkehren', () => {
    const p = [{ x: 10, y: 20 }, { x: 300, y: 30 }, { x: 320, y: 280 }, { x: 5, y: 260 }];
    const q = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const h = homography(p, q);
    p.forEach((pt, i) => { const r = applyH(h, pt.x, pt.y); expect(r.x).toBeCloseTo(q[i].x, 6); expect(r.y).toBeCloseTo(q[i].y, 6); });
    const back = applyH(invert3(h), 50, 50);
    expect(applyH(h, back.x, back.y).x).toBeCloseTo(50, 6);
  });
  it('Kalibrierpunkte liegen 90° auseinander am Doppelrand', () => {
    expect(CALIB).toHaveLength(4);
    for (const c of CALIB) expect(Math.hypot(c.x, c.y)).toBeCloseTo(170, 6);
    // die Punkte liegen genau auf den Drähten: etwas daneben gilt als verschiedenes Segment
    expect(hitAt(CALIB[0].x * 0.99 - 1, CALIB[0].y * 0.99).segment).not.toBe(hitAt(CALIB[0].x * 0.99 + 1, CALIB[0].y * 0.99).segment);
  });
  it('calibrate erkennt unplausible Punkte (alle auf einer Linie)', () => {
    expect(calibrate([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }])).toBeNull();
  });
  it('Rechteck-Koordinaten sind umkehrbar', () => {
    const { u, v } = boardToRect(37, -52);
    const b = rectToBoard(Math.round(u), Math.round(v));
    expect(Math.abs(b.x - 37)).toBeLessThan(1);
    expect(Math.abs(b.y + 52)).toBeLessThan(1);
  });
});

describe('Dart finden (künstliche Bilder)', () => {
  const calib = calibrate(CALIB.map((c) => applyH(Hf, c.x, c.y)));
  const nadir = applyH(calib.toBoard, W / 2, H / 2);

  it('Kalibrierung aus den Bildpunkten stimmt mit der Kamera überein', () => {
    expect(calib).not.toBeNull();
    const p = applyH(calib.toBoard, ...Object.values(applyH(Hf, 40, -60)));
    expect(p.x).toBeCloseTo(40, 3);
    expect(p.y).toBeCloseTo(-60, 3);
  });

  it('ohne neuen Dart: nichts gefunden, Ruhe im Bild', () => {
    const a = rectify(render(), calib.toImage);
    const b = rectify(render(), calib.toImage);
    expect(findDart(a, b, nadir)).toBeNull();
    expect(motion(a, b)).toBeLessThan(1);
  });

  it('findet die Spitze mehrerer Darts (Fehler unter 8 mm) und das richtige Feld bei Triple/Single', () => {
    const empty = rectify(render(), calib.toImage);
    let prev = empty;
    const placed = [];
    for (const tip of [{ x: 0, y: -103 }, { x: 60, y: 70 }, { x: -80, y: 20 }]) { // T20, ..., ...
      placed.push(tip);
      const cur = rectify(render(placed), calib.toImage);
      const d = findDart(prev, cur, nadir);
      expect(d).not.toBeNull();
      expect(d.big).toBe(false);
      expect(Math.hypot(d.x - tip.x, d.y - tip.y)).toBeLessThan(8);
      prev = cur;
    }
    // erster Dart: T20 sicher getroffen
    const first = findDart(empty, rectify(render([{ x: 0, y: -103 }]), calib.toImage), nadir);
    expect(first.hit.label).toBe('T20');
  });

  it('zu großer Fleck (z. B. Hand) wird als „groß“ gemeldet, nicht als Dart', () => {
    const empty = rectify(render(), calib.toImage);
    const hand = render();
    for (let y = 150; y < 600; y++) for (let x = 150; x < 600; x++) hand.data[y * W + x] = 15;
    const r = findDart(empty, rectify(hand, calib.toImage), nadir);
    expect(r.big).toBe(true);
  });

  it('DETECT hat sinnvolle Grenzen', () => {
    expect(DETECT.minArea).toBeLessThan(DETECT.maxArea);
    expect(RECT_SIZE).toBe(400);
  });
});

describe('Tracker (Ablauf über Bildfolgen)', () => {
  const calib = calibrate(CALIB.map((c) => applyH(Hf, c.x, c.y)));
  const nadir = applyH(calib.toBoard, W / 2, H / 2);
  const rect = (darts) => rectify(render(darts), calib.toImage);

  it('meldet Darts erst nach Ruhe, dann einzeln; Ziehen der Darts wird erkannt', () => {
    const tr = new Tracker({ nadir, stableMs: 500 });
    const e0 = rect([]);
    tr.reset(e0);
    let t = 0;
    const events = [];
    const feed = (r, n = 1) => { for (let i = 0; i < n; i++) { t += 250; events.push(...tr.push(r, t)); } };
    feed(e0, 3);
    expect(events).toEqual([]);
    // Dart fliegt: nach dem Einschlag ist das Bild ruhig → ein Ereignis, nicht mehrere
    const withOne = rect([{ x: 0, y: -103 }]);
    feed(withOne, 1);
    expect(events).toEqual([]); // erst Aktivität erfassen, noch nicht stabil
    feed(withOne, 4);
    expect(events.filter((e) => e.type === 'dart')).toHaveLength(1);
    expect(events[0].dart.hit.label).toBe('T20');
    // weiter ruhig: kein zweites Ereignis
    feed(withOne, 6);
    expect(events).toHaveLength(1);
    // zwei Darts gleichzeitig angekommen
    const withThree = rect([{ x: 0, y: -103 }, { x: 60, y: 70 }, { x: -80, y: 20 }]);
    feed(withThree, 5);
    expect(events.filter((e) => e.type === 'dart')).toHaveLength(3);
    // Darts gezogen
    feed(e0, 6);
    expect(events.at(-1)).toEqual({ type: 'cleared' });
  });

  it('Hand im Bild ist „busy“ und erzeugt keinen Dart', () => {
    const tr = new Tracker({ nadir, stableMs: 500 });
    const e0 = rect([]);
    tr.reset(e0);
    const hand = render();
    for (let y = 150; y < 600; y++) for (let x = 150; x < 600; x++) hand.data[y * W + x] = 15;
    const handRect = rectify(hand, calib.toImage);
    const ev = [];
    let t = 0;
    for (let i = 0; i < 8; i++) { t += 250; ev.push(...tr.push(i === 0 ? handRect : handRect, t)); }
    expect(ev.some((e) => e.type === 'dart')).toBe(false);
    expect(ev.some((e) => e.type === 'busy')).toBe(true);
  });

  it('changedCount und findDarts sind konsistent', () => {
    const a = rect([]);
    const b = rect([{ x: 40, y: 40 }]);
    expect(changedCount(a, a)).toBe(0);
    expect(changedCount(a, b)).toBeGreaterThan(100);
    expect(findDarts(a, b, nadir).darts).toHaveLength(1);
  });
});
