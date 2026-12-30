// Ton: Einschläge und Applaus werden im Browser erzeugt (Web Audio), die Ansagen liegen als fertige Aufnahmen
// hintereinander in caller.bin (Verzeichnis: caller-clips.js). Ohne Ton läuft alles gleich weiter, nur stumm.
import { CLIPS } from './caller-clips.js';

const PREF_KEY = 'darts:sound';
export const SOUND_OPTIONS = [['fx', 'Geräusche'], ['call', 'Caller'], ['show', 'Gegner-Würfe zeigen']];
const DEFAULTS = { on: true, fx: true, call: true, show: true };

let prefs = (() => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREF_KEY)) }; } catch { return { ...DEFAULTS }; } })();
export const soundPrefs = () => ({ ...prefs });
export function setSoundPref(key, value) {
  prefs = { ...prefs, [key]: value };
  try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* gesperrt */ }
  if (!prefs.on || !prefs.call) stopCall();
  if (prefs.on) unlock();
  if (master) master.gain.value = prefs.on ? 1 : 0; // schneidet auch laufenden Jubel ab
}

let ctx = null;
let master = null;
let dry = null;   // direkter Weg
let hall = null;  // Nachhall der Arena
let pack = null;  // Promise mit den Bytes aller Ansagen
const decoded = new Map();
const fx = {};

/** Browser erlauben Ton erst nach einer Berührung; nach Anruf oder Sperrbildschirm muss er neu geweckt werden. */
function unlock() {
  if (!prefs.on) return;
  try {
    if (!ctx) build();
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch { ctx = null; }
}

export function installSound() {
  // pointerup/click: Safari zählt erst das Loslassen als Berührung
  for (const t of ['pointerdown', 'pointerup', 'click', 'keydown']) document.addEventListener(t, unlock, { passive: true, capture: true });
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest?.('button:not(:disabled)');
    if (b && b.dataset.act !== 'seg') play('tick', { gain: 0.16 }); // Felder in „Einzeln“ klingen wie ein Einschlag
  }, { passive: true });
}

function build() {
  const AC = window.AudioContext ?? window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.connect(ctx.destination);
  const out = ctx.createDynamicsCompressor();
  out.connect(master);
  dry = ctx.createGain(); dry.connect(out);
  const conv = ctx.createConvolver();
  conv.buffer = render(1.5, 2, (t, r) => r() * (1 - t / 1.5) ** 3.2);
  hall = ctx.createGain(); hall.gain.value = 0.3;
  hall.connect(conv); conv.connect(out);
  fx.tick = render(0.03, 1, (t, r) => (Math.sin(2 * Math.PI * 1500 * t) * 0.6 + r() * 0.4) * Math.exp(-t * 260));
  // Einschlag: Spitze ins Sisal (kurzes helles Knistern) auf dumpfem Holz
  fx.thud = render(0.22, 1, (t, r) => Math.sin(2 * Math.PI * (92 * t + 1.7 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 26) * 0.7 + r() * Math.exp(-t * 210) * 0.5);
  // daneben: härter und hohler (Ring, Wand)
  fx.miss = render(0.2, 1, (t, r) => Math.sin(2 * Math.PI * 215 * t) * Math.exp(-t * 34) * 0.6 + Math.sin(2 * Math.PI * 530 * t) * Math.exp(-t * 60) * 0.35 + r() * Math.exp(-t * 120) * 0.35);
  // aufwendiger: erst nach der Berührung rechnen, damit der erste Tipp nicht hakt
  setTimeout(() => { fx.applause = applause(2.8); }, 600);
  setTimeout(() => { fx.roar = roar(4.6); }, 1200);
}

/** Klang aus einer Funktion der Zeit: f(t, zufall) liefert −1…1. */
function render(sec, channels, f) {
  const n = Math.ceil(ctx.sampleRate * sec);
  const buf = ctx.createBuffer(channels, n, ctx.sampleRate);
  const r = () => Math.random() * 2 - 1;
  for (let c = 0; c < channels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] = f(i / ctx.sampleRate, r); }
  return buf;
}

/** Applaus: viele einzelne Klatscher mit eigener Tonhöhe, schnell anschwellend, langsam ausklingend. */
function applause(sec) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(2, Math.ceil(sr * sec), sr);
  const L = buf.getChannelData(0); const R = buf.getChannelData(1);
  for (let k = 0; k < 900; k++) {
    const t0 = Math.random() * (sec - 0.05);
    const vol = Math.min(1, t0 / 0.25) * (1 - t0 / sec) ** 1.2 * (0.05 + Math.random() * 0.12);
    const pan = Math.random();
    const f = 700 + Math.random() * 1500;
    const s0 = Math.floor(t0 * sr); const len = Math.floor(sr * 0.03);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const v = (Math.random() * 2 - 1) * Math.sin(2 * Math.PI * f * t + 1) * Math.exp(-t * 170) * vol;
      L[s0 + i] += v * (1 - pan); R[s0 + i] += v * pan;
    }
  }
  return buf;
}

/** Die Halle tobt: Stimmengewirr (Rauschen durch die Klangräume eines gerufenen „Aah“), einzelne Pfiffe, viel Applaus. */
function roar(sec) {
  const buf = applause(sec);
  const sr = ctx.sampleRate;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    // drei Resonatoren (Hz, Güte, Anteil)
    const f = [[720, 5, 1], [1180, 7, 0.7], [2500, 9, 0.25]].map(([hz, q, g]) => { const r = Math.exp((-Math.PI * hz) / q / sr); return { a: 2 * r * Math.cos((2 * Math.PI * hz) / sr), b: -r * r, g: g * (1 - r) * 2.4, y1: 0, y2: 0 }; });
    const wob = [Math.random() * 6, Math.random() * 6];
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const x = Math.random() * 2 - 1;
      let v = 0;
      for (const k of f) { const y = x + k.a * k.y1 + k.b * k.y2; k.y2 = k.y1; k.y1 = y; v += y * k.g; }
      const env = Math.min(1, t / 0.45) * Math.min(1, (sec - t) / (sec * 0.55)) * (0.8 + 0.12 * Math.sin(t * 7 + wob[0]) + 0.08 * Math.sin(t * 17 + wob[1]));
      d[i] = (d[i] + v * env * 0.5) * 0.65;
    }
  }
  for (let k = 0; k < 4; k++) { // Pfiffe
    const s0 = Math.floor((0.4 + Math.random() * (sec - 2)) * sr); const hz = 2100 + Math.random() * 900; const pan = Math.random(); let ph = 0;
    const n = Math.floor(0.45 * sr);
    for (let i = 0; i < n; i++) {
      const u = i / n; ph += (2 * Math.PI * hz * (1 + 0.28 * Math.sin(Math.PI * u))) / sr;
      const v = Math.sin(ph) * Math.sin(Math.PI * u) * 0.035;
      buf.getChannelData(0)[s0 + i] += v * (1 - pan); buf.getChannelData(1)[s0 + i] += v * pan;
    }
  }
  return buf;
}

function source(buffer, { gain = 1, rate = 1, wet = 0 } = {}) {
  const s = ctx.createBufferSource();
  s.buffer = buffer; s.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = gain;
  s.connect(g); g.connect(dry);
  if (wet) { const w = ctx.createGain(); w.gain.value = wet; g.connect(w); w.connect(hall); }
  return s;
}

function play(name, opt) {
  if (!prefs.on || !prefs.fx || ctx?.state !== 'running' || !fx[name]) return;
  source(fx[name], opt).start();
}

/** Ein Dart schlägt ein; jeder klingt etwas anders. */
export const thud = (hit) => play(hit?.label === 'MISS' ? 'miss' : 'thud', { gain: 0.8 + Math.random() * 0.2, rate: 0.9 + Math.random() * 0.22, wet: 0.5 });
/** Publikum: 1 Beifall (ab 100), 2 kräftiger (ab 140, Leg), 3 die Halle tobt (180, Match). */
export const crowd = (level) => (level === 3 ? play('roar', { gain: 0.8, wet: 0.7 }) : play('applause', { gain: level === 2 ? 0.85 : 0.4, wet: 0.7 }));
export const crowdLevel = (score) => (score === 180 ? 3 : score >= 140 ? 2 : score >= 100 ? 1 : 0);

// ---- Caller ----------------------------------------------------------------------------------

const loadPack = () => (pack ??= fetch(new URL('./caller.bin', import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch(() => { pack = null; return null; }));
/** Ansagen früh laden, damit die erste nicht zu spät kommt. */
export function preloadCaller() { if (prefs.on && prefs.call) loadPack(); }

async function clip(key) {
  if (decoded.has(key)) return decoded.get(key);
  const bytes = await loadPack();
  const at = CLIPS[key];
  if (!bytes || !at || !ctx) return null;
  // ältere Safari-Versionen kennen decodeAudioData nur mit Rückruf
  const buf = await new Promise((ok, no) => { ctx.decodeAudioData(bytes.slice(at[0], at[0] + at[1]), ok, no)?.catch?.(no); }).catch(() => null);
  if (buf) decoded.set(key, buf);
  return buf;
}

let call = 0;       // laufende Nummer: eine neue Ansage löst die alte ab
let sounding = [];
export function stopCall() {
  call++;
  for (const s of sounding) { try { s.stop(); } catch { /* schon zu Ende */ } }
  sounding = [];
}

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Ansage aus mehreren Teilen, z. B. ['req', 40]. Endet immer, auch wenn kein Ton möglich ist. */
export async function announce(...keys) {
  stopCall();
  if (!prefs.on || !prefs.call || ctx?.state !== 'running') return;
  const mine = call;
  const bufs = await Promise.race([Promise.all(keys.map((k) => clip(k === 180 && Math.random() < 0.5 ? '180b' : k))), wait(1500)]);
  if (!bufs || mine !== call || ctx?.state !== 'running') return;
  let at = ctx.currentTime + 0.02;
  const start = at;
  for (const b of bufs) {
    if (!b) continue;
    const s = source(b, { gain: 1.1, wet: 0.45 });
    s.start(at);
    sounding.push(s);
    at += b.duration - 0.06;
  }
  await wait((at - start) * 1000);
}
