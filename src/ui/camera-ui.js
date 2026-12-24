// Kamera-Panel: Handy-Kamera auf dem Stativ, Kalibrierung per Antippen, Dart-Vorschläge zur Bestätigung.
// Die Bildlogik liegt in core/vision.js; hier stehen nur Kamerazugriff, Zeichnen und Eingaben.
import { R, SEGMENTS, hitAt } from '../core/board.js';
import { CALIB, RECT_SIZE, RECT_MM, calibrate, rectify, Tracker, applyH, boardToRect, pointFromRect } from '../core/vision.js';
import { esc, info } from './dom.js';

const CAL_KEY = 'darts:cam';
const STATS_KEY = 'darts:camstats';
const MAX_W = 960; // Auswertungsbreite: genug für Dart-Spitzen, schnell genug für ~4 Bilder pro Sekunde

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* voll/gesperrt */ } };

export class CameraController {
  /** onDart(hit, x, y) wird nach Bestätigung durch den Spieler aufgerufen. */
  constructor({ onDart, onChange = () => {} }) {
    this.onDart = onDart;
    this.onChange = onChange;
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.work = document.createElement('canvas');
    this.stream = null;
    this.cal = null;          // { toBoard, toImage, pts, w, h }
    this.mode = 'off';        // off | calibrating | review | running
    this.points = [];         // beim Kalibrieren angetippte Bildpunkte
    this.tracker = null;
    this.queue = [];          // Vorschläge: { x, y, hit, area, orig }
    this.status = '';
    this.error = '';
    this.timer = null;
    this.auto = false;
    this.stats = load(STATS_KEY, { n: 0, ok: 0, fixed: 0, err: 0 });
    this.frame = null;        // letztes entzerrtes Bild für die Anzeige
    this.snapshot = null;     // eingefrorenes Rohbild zum Kalibrieren (ImageData)
    this.root = null;
  }

  // ---- Kamera ----------------------------------------------------------------------------

  async start() {
    this.error = '';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (!this.root) { stream.getTracks().forEach((t) => t.stop()); return; } // Ansicht inzwischen verlassen
      this.stream = stream;
      this.video.srcObject = this.stream;
      await this.video.play();
      for (let i = 0; i < 20 && !this.video.videoWidth; i++) await new Promise((r) => { setTimeout(r, 100); }); // erstes Bild abwarten
      const saved = load(CAL_KEY, null);
      this.mode = saved?.pts?.length === 4 ? 'running' : 'calibrating';
      if (saved?.pts?.length === 4) this.useCalibration(saved.pts, saved.w, saved.h);
      else this.beginCalibration();
      this.loop();
    } catch (e) {
      this.error = e?.name === 'NotAllowedError' ? 'Kamerazugriff wurde nicht erlaubt.' : `Kamera nicht verfügbar: ${e?.message ?? e}`;
      this.mode = 'off';
    }
    this.draw();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mode = 'off';
    this.queue = [];
    this.tracker = null;
  }

  /** Aktuelles Kamerabild als Graustufenfeld (und Farbbild für die Anzeige). */
  grab() {
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    if (!vw || !vh) return null;
    const w = Math.min(MAX_W, vw);
    const h = Math.round((vh * w) / vw);
    this.work.width = w; this.work.height = h;
    const ctx = this.work.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(this.video, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * img.data[j] + 0.587 * img.data[j + 1] + 0.114 * img.data[j + 2];
    return { data: g, w, h, rgba: img };
  }

  // ---- Kalibrierung -----------------------------------------------------------------------

  beginCalibration() {
    this.mode = 'calibrating';
    this.points = [];
    this.error = '';
    const f = this.grab();
    this.snapshot = f?.rgba ?? null;
    this.snapW = f?.w; this.snapH = f?.h;
  }

  useCalibration(pts, w, h) {
    const c = calibrate(pts);
    if (!c) { this.error = 'Kalibrierung unbrauchbar, bitte neu antippen.'; this.beginCalibration(); return false; }
    this.cal = { ...c, pts, w, h };
    const nadir = applyH(c.toBoard, w / 2, h / 2);
    this.tracker = new Tracker({ nadir });
    this.status = 'Brett leer? Dann werfen.';
    return true;
  }

  tapCalibration(x, y) {
    this.points.push({ x, y });
    if (this.points.length < 4) return;
    const c = calibrate(this.points);
    if (!c) { this.error = 'Die vier Punkte ergeben keine gültige Ansicht. Bitte neu antippen.'; this.points = []; return; }
    this.mode = 'review';
    this.pendingCal = { pts: this.points.slice(), w: this.snapW, h: this.snapH };
    this.useCalibration(this.pendingCal.pts, this.pendingCal.w, this.pendingCal.h);
    this.mode = 'review';
  }

  acceptCalibration() {
    store(CAL_KEY, this.pendingCal);
    this.mode = 'running';
    this.tracker = new Tracker({ nadir: applyH(this.cal.toBoard, this.cal.w / 2, this.cal.h / 2) });
  }

  // ---- Auswertung -------------------------------------------------------------------------

  loop() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 250);
  }

  tick() {
    if (!this.stream) return;
    if (this.mode !== 'running' && this.mode !== 'review') return;
    const g = this.grab();
    if (!g || !this.cal || g.w !== this.cal.w || g.h !== this.cal.h) {
      if (g && this.cal && (g.w !== this.cal.w || g.h !== this.cal.h)) { this.error = 'Die Kameraauflösung hat sich geändert: bitte neu kalibrieren.'; this.beginCalibration(); this.draw(); }
      return;
    }
    const rect = rectify(g, this.cal.toImage);
    this.frame = rect;
    if (this.mode === 'running') {
      for (const ev of this.tracker.push(rect, performance.now())) {
        if (ev.type === 'dart') this.propose(ev.dart);
        else if (ev.type === 'busy') this.status = 'Hand im Bild … ich warte.';
        else if (ev.type === 'cleared') this.status = 'Darts gezogen. Bereit.';
      }
    }
    this.paintLive();
  }

  propose(d) {
    this.queue.push({ ...d, orig: { x: d.x, y: d.y } });
    this.status = 'Dart erkannt: bitte bestätigen.';
    if (this.auto) this.confirm();
    else this.draw();
  }

  confirm() {
    const p = this.queue.shift();
    if (!p) return;
    const moved = Math.hypot(p.x - p.orig.x, p.y - p.orig.y);
    this.stats = { n: this.stats.n + 1, ok: this.stats.ok + (moved < 1 ? 1 : 0), fixed: this.stats.fixed + (moved < 1 ? 0 : 1), err: this.stats.err + (moved < 1 ? 0 : moved) };
    store(STATS_KEY, this.stats);
    this.status = this.queue.length ? 'Nächster Dart …' : 'Warte auf den nächsten Wurf.';
    this.onDart(p.hit, p.x, p.y);
  }

  correct(u, v) {
    const p = this.queue[0];
    if (!p) return;
    const c = pointFromRect(u, v);
    p.x = c.x; p.y = c.y; p.hit = c.hit;
    this.draw();
  }

  // ---- Darstellung ------------------------------------------------------------------------

  attach(container) {
    this.root = container;
    this.draw();
  }

  detach() { this.stop(); this.root = null; }

  draw() {
    const el = this.root;
    if (!el) return;
    const s = this.stats;
    const stat = s.n ? `Vorschläge: ${s.ok} von ${s.n} ohne Korrektur (${Math.round((s.ok / s.n) * 100)} %)${s.fixed ? `, mittlere Abweichung korrigierter ${(s.err / s.fixed).toFixed(1).replace('.', ',')} mm` : ''}` : 'Noch keine Vorschläge bewertet.';
    if (this.mode === 'off') {
      el.innerHTML = `<div class="cam"><p class="small">Kamera ${info('Handy auf dem Stativ mittig und möglichst frontal vor das Board stellen, Scheibe gut und schattenfrei ausleuchten, Handy danach nicht mehr bewegen. Das Kamerabild verlässt dein Gerät nicht.', 'Kamera')}</p>
        ${this.error ? `<p class="bad small">${esc(this.error)}</p>` : ''}<div class="actions"><button class="primary" data-cam="start">Kamera starten</button></div><p class="muted small">${stat}</p></div>`;
      return;
    }
    if (this.mode === 'calibrating') {
      const i = this.points.length;
      el.innerHTML = `<div class="cam"><p><b>Kalibrieren (${i + 1} von 4):</b> Tippe im Bild auf den Draht zwischen <b>${CALIB[i]?.name ?? ''}</b> am <b>äußeren Rand des Doppelrings</b>.</p>
        ${this.error ? `<p class="bad small">${esc(this.error)}</p>` : ''}
        <canvas id="cam-cal" class="camcanvas"></canvas>
        <div class="actions"><button data-cam="recal-reset">Von vorn</button><button data-cam="stop">Kamera aus</button></div></div>`;
      const cv = el.querySelector('#cam-cal');
      const img = this.snapshot;
      if (img) {
        cv.width = img.width; cv.height = img.height;
        const ctx = cv.getContext('2d');
        ctx.putImageData(img, 0, 0);
        ctx.strokeStyle = '#2ecc71'; ctx.lineWidth = 3; ctx.fillStyle = '#2ecc71'; ctx.font = '22px sans-serif';
        this.points.forEach((p, k) => { ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, 7); ctx.stroke(); ctx.fillText(CALIB[k].name, p.x + 12, p.y - 10); });
        cv.addEventListener('click', (e) => {
          const r = cv.getBoundingClientRect();
          this.tapCalibration(((e.clientX - r.left) / r.width) * cv.width, ((e.clientY - r.top) / r.height) * cv.height);
          this.draw();
        });
      }
      return;
    }
    const q = this.queue[0];
    const review = this.mode === 'review';
    el.innerHTML = `<div class="cam">
      ${review ? `<p><b>Passt das Raster?</b> ${info('Die Kreise und Linien sollten genau auf den Drähten der Scheibe liegen. Wenn nicht, kalibriere neu.', 'Raster')}</p>` : `<p class="small">${esc(this.status || 'Bereit.')}</p>`}
      <canvas id="cam-live" class="camcanvas" width="${RECT_SIZE}" height="${RECT_SIZE}"></canvas>
      ${review ? `<div class="actions"><button class="primary" data-cam="cal-ok">Passt, speichern</button><button data-cam="recal">Neu kalibrieren</button></div>` : q ? `
        <p>Erkannt: <b>${esc(q.hit.label)}</b> <span class="muted small">(${q.hit.score} Punkte)</span> ${info('Stimmt es nicht? Tippe auf den richtigen Punkt im Bild.', 'Erkannt')}</p>
        <div class="actions"><button class="primary" data-cam="ok">OK</button><button data-cam="miss">Fehlwurf</button><button data-cam="skip">Verwerfen</button></div>` : `
        <div class="actions"><button data-cam="miss">Fehlwurf / Abpraller</button><button data-cam="reset">Brett ist leer (Referenz neu)</button><button data-cam="recal">Neu kalibrieren</button><button data-cam="stop">Kamera aus</button></div>
        <label class="small"><input type="checkbox" data-cam="auto" ${this.auto ? 'checked' : ''}> Vorschläge automatisch übernehmen (Rückgängig bleibt möglich)</label>`}
      <p class="muted small">${stat}</p></div>`;
    const cv = el.querySelector('#cam-live');
    cv.addEventListener('click', (e) => {
      if (!this.queue[0]) return;
      const r = cv.getBoundingClientRect();
      this.correct(((e.clientX - r.left) / r.width) * RECT_SIZE, ((e.clientY - r.top) / r.height) * RECT_SIZE);
    });
    this.paintLive();
  }

  paintLive() {
    const cv = this.root?.querySelector('#cam-live');
    if (!cv || !this.frame) return;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(RECT_SIZE, RECT_SIZE);
    for (let i = 0; i < this.frame.data.length; i++) { const v = this.frame.data[i]; img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    // Raster der Scheibe zur Kontrolle
    const c = RECT_SIZE / 2;
    ctx.strokeStyle = 'rgba(46,204,113,.75)'; ctx.lineWidth = 1;
    for (const r of [R.bull, R.outerBull, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) { ctx.beginPath(); ctx.arc(c, c, (r * c) / RECT_MM, 0, 7); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(46,204,113,.35)';
    for (let i = 0; i < 20; i++) {
      const a = ((i * 18 + 9) * Math.PI) / 180;
      ctx.beginPath(); ctx.moveTo(c + Math.sin(a) * R.outerBull, c - Math.cos(a) * R.outerBull); ctx.lineTo(c + Math.sin(a) * R.doubleOut, c - Math.cos(a) * R.doubleOut); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(46,204,113,.9)'; ctx.font = '13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    SEGMENTS.forEach((n, i) => { const a = (i * 18 * Math.PI) / 180; ctx.fillText(String(n), c + Math.sin(a) * 186, c - Math.cos(a) * 186); });
    const q = this.queue[0];
    if (q) {
      const { u, v } = boardToRect(q.x, q.y);
      ctx.strokeStyle = '#f9c74f'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(u, v, 9, 0, 7); ctx.moveTo(u - 14, v); ctx.lineTo(u + 14, v); ctx.moveTo(u, v - 14); ctx.lineTo(u, v + 14); ctx.stroke();
    }
  }

  /** Klicks auf [data-cam]; true, wenn behandelt. */
  handleClick(e) {
    const b = e.target.closest('[data-cam]');
    if (!b) return false;
    const a = b.dataset.cam;
    if (a === 'start') this.start();
    else if (a === 'stop') { this.stop(); this.draw(); }
    else if (a === 'recal' || a === 'recal-reset') { this.beginCalibration(); this.draw(); }
    else if (a === 'cal-ok') { this.acceptCalibration(); this.draw(); }
    else if (a === 'ok') this.confirm(), this.draw();
    else if (a === 'skip') { this.queue.shift(); this.draw(); }
    else if (a === 'miss') { this.queue.shift(); this.onDart(hitAt(1e9, 1e9), 0, 0); this.draw(); }
    else if (a === 'reset') { if (this.frame) this.tracker?.reset(this.frame); this.queue = []; this.status = 'Referenz neu gesetzt.'; this.draw(); }
    else if (a === 'auto') { this.auto = b.checked; }
    return true;
  }
}
