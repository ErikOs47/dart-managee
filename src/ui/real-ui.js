// Real-Life-Match: Du wirfst am echten Board und tippst deine Aufnahmen ein, der Gegner wirft im Modell.
// Alle Regeln liegen in core/reallife.js (RealMatch); die Ansicht sammelt nur Eingaben.
import { RealMatch } from '../core/reallife.js';
import { checkoutRoute, finishPlan } from '../core/checkout.js';
import { hitAt, makeHit } from '../core/board.js';
import { boardSvg, dartSvg, wayTargetSvg, toBoard, toDisplay, fromDisplay } from './board-svg.js';
import { CameraController } from './camera-ui.js';
import { keepAwake } from './wakelock.js';
import { computeStats } from '../core/stats.js';
import { buzz, callout, esc, fmt1, info } from './dom.js';
import { announce, crowd, crowdLevel, preloadCaller, setSoundPref, soundPrefs, stopCall, thud } from './sound.js';

export const REAL_SAVE_KEY = 'darts:realmatch';
const UNDO_DEPTH = 24;
const INPUT_KEY = 'darts:realinput';
const DART_MS = 850; // Abstand der Gegner-Darts
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const MODES = [['zahl', 'Gesamt'], ['einzeln', 'Einzeln'], ['scheibe', 'Scheibe'], ['kamera', 'Kamera']];

const fieldName = (label) => (label === 'MISS' ? 'Miss' : label === 'BULL' ? 'Bull' : label);
const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)} %`);

export class RealMatchView {
  /**
   * match: laufendes RealMatch oder null (dann wird zuerst gefragt, wer beginnt; `build(first)` erzeugt es).
   * meta wird mit dem Spielstand gespeichert (Rückkehr nach Neuladen).
   */
  constructor(root, { solo = false, match = null, build, oppName, oppInfo = '', formatText = '', onExit, onFinished, meta = null, feed = [], entry = null }) {
    this.root = root;
    this.solo = solo;
    this.m = match;
    this.build = build;
    this.oppName = oppName;
    this.oppInfo = oppInfo;
    this.formatText = formatText;
    this.onExit = onExit;
    this.onFinished = onFinished;
    this.meta = meta;
    this.history = [];
    this.show = null;      // Gegneraufnahmen, die gerade Dart für Dart gezeigt werden: { visits, i }
    this.run = 0;          // laufende Nummer der Vorführung; erhöht = abgebrochen
    this.resetEntry();
    preloadCaller();
    this.input = (() => { try { return MODES.find(([k]) => k === localStorage.getItem(INPUT_KEY))?.[0] ?? 'zahl'; } catch { return 'zahl'; } })();
    keepAwake(true);
    this.cam = new CameraController({ onDart: (hit, x, y) => this.dart(hit, x, y) });
    this.error = '';
    this.feed = [...feed]; // Textzeilen der letzten Aufnahmen
    this.booked = false;   // Ergebnis an die Karriere übergeben
    this.shown = null;     // zuletzt angezeigte Restpunkte (für die Bewegung der Anzeige)
    this.onKey = (e) => this.key(e);
    this.onClick = (e) => this.click(e);
    root.addEventListener('click', this.onClick);
    window.addEventListener('keydown', this.onKey);
    const resumed = !!this.m;
    if (solo && !this.m) this.m = this.build(0);
    if (entry && this.m && !this.m.finished) this.restoreEntry(entry);
    this.render();
    if (!resumed && this.m) announce('on');
  }

  destroy() {
    this.run++;
    stopCall();
    keepAwake(false);
    this.cam.detach();
    window.removeEventListener('keydown', this.onKey);
    this.root.classList.remove('still');
    this.root.removeEventListener('click', this.onClick);
    this.root.innerHTML = '';
  }

  // ---- Ablauf ----------------------------------------------------------------

  start(first) {
    this.m = this.build(first);
    this.next(['on']); // beginnt der Gegner, wirft er sofort
  }

  snapshot() {
    this.history.push({ m: JSON.stringify(this.m.toJSON()), feed: [...this.feed] });
    if (this.history.length > UNDO_DEPTH) this.history.shift();
  }

  undo() {
    const h = this.history.pop();
    if (!h) return;
    this.run++; this.show = null;
    stopCall();
    this.m = RealMatch.fromJSON(JSON.parse(h.m));
    this.feed = h.feed;
    this.error = '';
    this.resetEntry();
    this.save();
    this.render();
  }

  /** Ergebnis übernehmen: genau einmal, danach zurück. Bis dahin lässt sich die letzte Eingabe korrigieren. */
  book() {
    if (this.booked || !this.m?.finished) return;
    this.booked = true;
    try { localStorage.removeItem(REAL_SAVE_KEY); } catch { /* gesperrt */ }
    this.onFinished?.(this.m);
    this.onExit();
  }

  /** Große Einblendung zur eigenen Aufnahme: das Wichtigste gewinnt. */
  cheer(ev) {
    const t = ev.turn;
    const pts = t.shown ?? t.score;
    if (ev.matchWon) { buzz([30, 40, 30, 40, 80]); callout(this.solo ? 'Geschafft!' : 'Match!', 'good'); crowd(3); }
    else if (ev.legWon) { buzz([20, 40, 40]); callout(this.solo ? 'Finish!' : 'Leg!', 'good'); crowd(2); }
    else if (t.bust) { buzz(60); callout('Bust', 'bad'); }
    else if (pts === 180) { buzz([20, 30, 20, 30, 60]); callout('180!', 'gold'); crowd(3); }
    else if (pts >= 100) { buzz(20); callout(String(pts), 'gold'); crowd(crowdLevel(pts)); }
  }

  /** Was der Caller zu einer Aufnahme sagt. */
  callFor(ev) {
    const t = ev.turn;
    if (ev.matchWon) return ['match'];
    if (ev.setWon && this.m.format.setsToWin > 1) return ['set', 'on'];
    if (ev.legWon) return ['leg', 'on'];
    return [t.bust ? 0 : t.shown ?? t.score];
  }

  /**
   * Nach einer Eingabe des Menschen (oder zu Beginn): Der Gegner wirft, bis der Mensch wieder dran ist. Gerechnet und
   * gespeichert wird sofort, gezeigt danach Dart für Dart; Pausieren mittendrin verliert deshalb nichts.
   */
  next(call) {
    const visits = this.afterHuman();
    this.error = '';
    this.resetEntry();
    this.save();
    this.present(visits, call);
  }

  async present(visits, call) {
    const run = ++this.run;
    const stop = () => run !== this.run;
    const p = soundPrefs();
    this.show = p.show && visits.length ? { visits, i: 0 } : null;
    this.render();
    if (!visits.length || !p.show) {
      await announce(...call);
      for (const v of visits) { if (stop()) return; await wait(250); if (stop()) return; await announce(...this.callFor(v)); }
      if (!stop()) this.require();
      return;
    }
    await Promise.all([announce(...call), wait(700)]);
    for (let i = 0; i < visits.length; i++) {
      if (stop()) return;
      const v = visits[i];
      if (i) { this.show = { visits, i }; this.render(); }
      await wait(450);
      for (let n = 1; n <= v.darts.length; n++) {
        if (stop()) return;
        this.showDart(v, n);
        if (n < v.darts.length) await wait(DART_MS);
      }
      await wait(300);
      if (stop()) return;
      if (v.matchWon || v.legWon) { callout(v.matchWon ? 'Match' : 'Leg', 'bad'); crowd(v.matchWon ? 2 : 1); }
      else if (v.turn.score >= 100) { if (v.turn.score === 180) callout('180!', 'bad'); crowd(crowdLevel(v.turn.score)); }
      await Promise.all([announce(...this.callFor(v)), wait(900)]);
    }
    if (!stop()) this.endShow();
  }

  /** Vorführung zu Ende oder übersprungen: zurück zur Eingabe. */
  endShow() {
    this.run++;
    this.show = null;
    this.render();
    this.require();
  }

  /** „You require …“, sobald du auf einem Finish stehst. */
  require() {
    const m = this.m;
    if (!m.finished && m.current === 0 && !m.turn.darts.length && checkoutRoute(m.remaining[0], 3)) announce('req', m.remaining[0]);
  }

  /** Der n-te Dart der gezeigten Gegneraufnahme steckt: Scheibe, Dart-Feld und Restpunkte nachziehen. */
  showDart(v, n) {
    const d = v.darts[n - 1];
    thud(d.hit);
    const layer = this.root.querySelector('#layer-darts');
    if (layer) layer.innerHTML = v.darts.slice(0, n).map((x, i) => dartSvg(toDisplay(x), i === n - 1)).join('');
    const slot = this.root.querySelectorAll('.thrown span');
    slot.forEach((s, i) => { s.className = i < n ? 'hit' : i === n ? 'on' : ''; });
    if (slot[n - 1]) slot[n - 1].textContent = d.hit.label === 'MISS' ? 'Miss' : d.hit.label;
    const last = n === v.darts.length;
    const sum = v.darts.slice(0, n).reduce((a, x) => a + x.hit.score, 0);
    const pick = this.root.querySelector('#pick');
    if (pick) pick.textContent = last && v.turn.bust ? 'Bust' : sum;
    const b = this.root.querySelector('.rs.opp b');
    if (b) b.textContent = last && v.turn.bust ? v.turn.start : v.turn.start - sum;
    if (this.shown) this.shown[1] = v.turn.start - (v.turn.bust ? 0 : sum);
  }

  afterHuman() {
    const visits = this.m.runOpponent();
    for (const v of visits) {
      const labels = v.darts.map((d) => d.hit.label).join(' · ');
      this.feed.push(`<b class="opp">${esc(this.oppName)}</b>: ${esc(labels)} = ${v.turn.score}${v.turn.bust ? ' (Bust)' : ''}${v.legWon ? ' · <b>Leg für Gegner</b>' : ''}`);
    }
    return visits;
  }

  setInput(mode) {
    this.input = mode;
    this.resetEntry();
    try { localStorage.setItem(INPUT_KEY, mode); } catch { /* gesperrt */ }
    this.save();
    if (mode !== 'kamera') this.cam.detach(); // schaltet die Kamera auch aus
    this.render();
  }

  /** Ein einzelner Dart des Menschen (Scheibe angetippt oder Kamera bestätigt). */
  dart(hit, x = 0, y = 0) {
    const m = this.m;
    if (!m || m.finished || m.current !== 0 || this.show) return;
    this.snapshot();
    const ev = m.enterDart(hit, { x, y });
    thud(hit);
    if (ev.turnEnded) {
      const t = ev.turn;
      this.feed.push(`<b class="me">Du</b>: ${esc(t.darts.map((d) => d.hit.label).join(' · '))} = ${t.score}${t.bust ? ' (Bust)' : ''}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
      this.cheer(ev);
      this.next(this.callFor(ev));
      return;
    }
    this.error = '';
    this.save();
    this.render();
  }

  // ---- Eingabe ohne Bildschirmtastatur: Gesamt (Tastenfeld) und Einzeln (Felder) ----

  /**
   * Weg für die Darts, die in dieser Aufnahme noch übrig sind (finishPlan), dazu `fresh`: Der letzte Dart ging woanders
   * hin als geplant, der Weg ist also neu. Zählt in „Einzeln“ auch angetippte, noch nicht bestätigte Darts mit.
   */
  way() {
    const m = this.m;
    if (m.finished || m.current !== 0 || this.show) return null;
    const thrown = m.turn.darts.map((d) => d.hit);
    let rest = m.remaining[0];
    if (this.input === 'einzeln') {
      if (this.calcPicks().status !== 'open') return null;
      for (const h of this.picks) { thrown.push(h); rest -= h.score; }
    }
    const left = 3 - thrown.length;
    const plan = finishPlan(rest, left);
    if (!plan) return null;
    const last = thrown.at(-1);
    const before = last && finishPlan(rest + last.score, left + 1);
    let r = rest;
    return { ...plan, fresh: !!before && before.darts[0].label !== last.label, steps: plan.darts.map((d, i) => { r -= d.score; return { label: fieldName(d.label), rest: r, last: plan.finish && i === plan.darts.length - 1 }; }) };
  }

  resetEntry() { this.tot = ''; this.fdarts = 3; this.dtries = 0; this.picks = []; this.mult = 1; }

  /** Angetippte, noch nicht bestätigte Aufnahme: wird mitgespeichert, damit eine Pause auch sie nicht verliert. */
  entryState() {
    return this.tot === '' && !this.picks.length ? null : { tot: this.tot, fdarts: this.fdarts, dtries: this.dtries, picks: this.picks };
  }

  restoreEntry(s) {
    const n = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);
    this.fdarts = n(s.fdarts, 1, 3, 3);
    this.dtries = n(s.dtries, 0, 3, 0);
    if (this.input === 'zahl' && /^\d{1,3}$/.test(s.tot)) this.tot = s.tot;
    if (this.input === 'einzeln' && Array.isArray(s.picks)) this.picks = s.picks.filter((h) => typeof h?.label === 'string' && Number.isInteger(h.score)).slice(0, 3 - this.m.turn.darts.length);
  }

  /** Nach jedem Tippen: merken und neu zeichnen. */
  typed() { this.error = ''; this.save(); this.render(); }

  /** Gesamt: Zustand der eingetippten Aufnahme. */
  calcTotal() {
    const rest = this.m.remaining[0];
    const n = this.tot === '' ? null : Number(this.tot);
    if (n === null) return { rest, n, status: 'open', left: rest, err: '' };
    const bust = n > rest || rest - n === 1;
    const finish = !bust && n === rest;
    const err = this.m.checkVisit(n, { darts: finish ? this.fdarts : 3 }) || '';
    return { rest, n, status: bust ? 'bust' : finish ? 'finish' : 'open', left: bust ? rest : rest - n, err };
  }

  padTotal(k) {
    if (k === 'back') this.tot = this.tot.slice(0, -1);
    else {
      let buf = this.tot === '0' ? k : this.tot + k;
      if (buf.length > 3 || Number(buf) > 180) buf = k;
      this.tot = buf;
    }
    this.typed();
  }

  submitTotal() {
    const m = this.m;
    if (!m || m.finished || m.current !== 0 || this.show || this.tot === '') return;
    const c = this.calcTotal();
    if (c.err) { this.error = c.err; this.render(); return; }
    const score = c.n;
    const darts = c.status === 'finish' ? this.fdarts : 3;
    this.snapshot();
    const ev = m.enterVisit(score, { darts, doubleTries: this.dtries });
    this.cheer(ev);
    this.feed.push(`<b class="me">Du</b>: ${c.status === 'bust' ? `${score} → Bust` : c.status === 'finish' ? `Finish ${score} mit ${darts} ${darts === 1 ? 'Dart' : 'Darts'}` : score}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
    this.next(this.callFor(ev));
  }

  /** Einzeln: Rest nach jedem gewählten Dart; Bust/Finish nach Double-Out-Regel. */
  calcPicks() {
    const m = this.m;
    const rest = m.remaining[0];
    const room = 3 - m.turn.darts.length;
    let r = rest; let status = 'open';
    const after = this.picks.map((h) => {
      r -= h.score;
      if (r < 0 || r === 1 || (r === 0 && !h.isDouble)) { status = 'bust'; return null; }
      if (r === 0) { status = 'finish'; return 0; }
      return r;
    });
    return { rest, room, after, status, sum: this.picks.reduce((a, h) => a + h.score, 0), left: status === 'bust' ? rest : r, full: status !== 'open' || this.picks.length >= room };
  }

  pick(seg) {
    if (seg === 'back') { this.picks.pop(); this.typed(); return; }
    if (this.calcPicks().full) return;
    this.picks.push(makeHit(seg === 'bull' || seg === 'outer' || seg === 'miss' ? seg : Number(seg), this.mult));
    thud(this.picks.at(-1));
    this.mult = 1; // nach jedem Dart zurück auf Single
    this.typed();
  }

  submitPicks() {
    const m = this.m;
    if (!m || m.finished || m.current !== 0 || this.show || !this.picks.length) return; // ohne Dart keine Aufnahme (Doppeltipp)
    this.snapshot();
    const queue = [...this.picks];
    let ev = null;
    while (!m.finished && m.current === 0) {
      ev = m.enterDart(queue.shift() ?? makeHit('miss'));
      if (ev.turnEnded) break;
    }
    const t = ev.turn;
    this.cheer(ev);
    this.feed.push(`<b class="me">Du</b>: ${esc(t.darts.map((d) => d.hit.label).join(' · '))} = ${t.score}${t.bust ? ' (Bust)' : ''}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
    this.next(this.callFor(ev));
  }

  dtriesRow(rest) {
    return rest <= 170 ? `<div class="dtries"><span>Darts auf Doppel ${info('Zähle jeden Dart, der auf ein Doppel ging, auch Fehlversuche. Das fließt in deine Doppelquote ein.', 'Doppelversuche')}</span>${[0, 1, 2, 3].map((n) => `<button class="${this.dtries === n ? 'primary' : 'ghost'}" data-act="dtries" data-n="${n}">${n}</button>`).join('')}</div>` : '';
  }

  confirmRow(ok, label = 'Weiter ✓') {
    return `<div class="actions"><button class="primary big" data-act="confirm" ${ok ? '' : 'disabled'}>${label}</button><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div>`;
  }

  entryTotal(rest, mine, way) {
    if (this.m.turn.darts.length) return `<p class="muted small">Diese Aufnahme hat schon einzelne Darts.</p><div class="actions"><button class="primary" data-act="mode-einzeln">Einzeln weiter</button><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div>`;
    const c = this.calcTotal();
    const res = c.status === 'bust' ? '<b class="bad">Bust</b>' : c.status === 'finish' ? '<b class="up">Finish!</b>' : `<b>${c.left}</b>`;
    const fin = c.status === 'finish' ? `<div class="dtries"><span>Darts bis Finish</span>${[1, 2, 3].map((n) => `<button class="${this.fdarts === n ? 'primary' : 'ghost'}" data-act="fdarts" data-n="${n}">${n}</button>`).join('')}</div>` : '';
    const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((k) => `<button data-act="padt" data-k="${k}">${k}</button>`).join('');
    return `<div class="tdisp two ${way && this.tot === '' ? 'hasway' : ''} ${c.err ? 'bad' : ''}">${way && this.tot === '' ? wayBar(way) : `<span><small>Aufnahme</small><b>${this.tot === '' ? '–' : this.tot}</b></span><span><small>Rest danach</small>${res}</span>`}</div>
      ${c.err ? `<p class="bad small">${esc(c.err)}</p>` : ''}
      ${fin}${this.dtriesRow(rest)}
      <div class="keypad ${rest <= 170 ? 'tight' : ''} ${fin ? 'fin' : ''}">${keys}<button class="ghost" data-act="padt" data-k="back" aria-label="Löschen">⌫</button><button data-act="padt" data-k="0">0</button><span></span></div>
      ${this.confirmRow(mine && this.tot !== '' && !c.err)}`;
  }

  entryFields(mine, way) {
    const c = this.calcPicks();
    const slots = [0, 1, 2].map((i) => {
      if (i >= c.room) return `<div class="dslot off"><small>Dart ${i + 1}</small><b>✓</b><em></em></div>`;
      const h = this.picks[i];
      const step = !h && way?.steps[i - this.picks.length];
      if (step) return `<div class="dslot way ${way.finish ? '' : 'setup'} ${way.fresh ? 'fresh' : ''} ${i === this.picks.length ? 'on' : ''}"><small>${step.last ? 'Finish' : way.finish ? `Ziel ${i + 1}` : 'Stellen'}</small><b>${step.label}</b><em>${step.last ? '✓' : step.rest}</em></div>`;
      const on = i === this.picks.length && !c.full;
      const rs = c.after[i];
      const lab = h ? (h.label === 'MISS' ? 'Miss' : h.label) : '–';
      return `<div class="dslot ${on ? 'on' : ''} ${h && rs === null ? 'bad' : ''}"><small>Dart ${i + 1}</small><b>${lab}</b><em>${h ? (rs === null ? 'Bust' : rs === 0 ? 'Finish' : rs) : ''}</em></div>`;
    }).join('');
    const res = c.status === 'bust' ? '<b class="bad">Bust</b>' : c.status === 'finish' ? '<b class="up">Finish!</b>' : `<b>${c.left}</b>`;
    // das nächste Feld des Wegs leuchtet auf den Tasten
    const next = way?.darts[0];
    const nextKey = next && ({ B: 'bull', OB: 'outer' }[next.kind] ?? String(next.n));
    const nextMult = next && ({ D: 2, T: 3, S: 1 }[next.kind] ?? 0);
    const lit = (s) => (nextKey === String(s) ? 'class="next"' : '');
    const mults = [[1, 'Single'], [2, 'Double'], [3, 'Triple']].map(([v, l]) => `<button class="${this.mult === v ? 'primary' : 'ghost'} m${v} ${nextMult === v && this.mult !== v ? 'next' : ''}" data-act="mult" data-n="${v}">${l}</button>`).join('');
    const dis = c.full ? 'disabled' : '';
    const nums = Array.from({ length: 20 }, (_, i) => `<button ${lit(i + 1)} data-act="seg" data-s="${i + 1}" ${dis}>${i + 1}</button>`).join('');
    return `<div class="dslots">${slots}<div class="dslot sum"><small>Rest</small>${res}<em>${c.sum ? `−${c.sum}` : ''}</em></div></div>
      <div class="mults">${mults}</div>
      <div class="segpad">${nums}
        <button ${lit('outer')} data-act="seg" data-s="outer" ${dis}>25</button><button ${lit('bull')} data-act="seg" data-s="bull" ${dis}>Bull</button><button class="ghost" data-act="seg" data-s="miss" ${dis}>Miss</button><button class="ghost" data-act="seg" data-s="back" aria-label="Letzten Dart löschen" ${this.picks.length ? '' : 'disabled'}>⌫</button></div>
      ${this.confirmRow(mine && this.picks.length > 0, this.picks.length && !c.full ? 'Weiter (Rest Miss)' : 'Weiter ✓')}`;
  }

  save() {
    try {
      // auch ein beendetes Match bleibt gespeichert, bis das Ergebnis übernommen ist (book)
      if (!this.m || this.booked) localStorage.removeItem(REAL_SAVE_KEY);
      else localStorage.setItem(REAL_SAVE_KEY, JSON.stringify({ match: this.m.toJSON(), meta: this.meta, feed: this.feed.slice(-30), entry: this.entryState() }));
    } catch { /* Speicher voll/gesperrt */ }
  }

  click(e) {
    if (this.cam.handleClick(e)) return;
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'first-me') this.start(0);
    else if (a === 'first-opp') this.start(1);
    else if (a === 'undo') this.undo();
    else if (a.startsWith('mode-')) this.setInput(a.slice(5));
    else if (a === 'miss') this.dart(hitAt(1e9, 1e9), 0, 0);
    else if (a === 'padt') this.padTotal(b.dataset.k);
    else if (a === 'seg') this.pick(b.dataset.s);
    else if (a === 'mult') { this.mult = Number(b.dataset.n); this.render(); }
    else if (a === 'fdarts') { this.fdarts = Number(b.dataset.n); this.typed(); }
    else if (a === 'dtries') { this.dtries = Number(b.dataset.n); this.typed(); }
    else if (a === 'confirm') { if (this.input === 'einzeln') this.submitPicks(); else this.submitTotal(); }
    else if (a === 'book') this.book();
    else if (a === 'skip') { stopCall(); this.endShow(); }
    else if (a === 'sound') { setSoundPref('on', !soundPrefs().on); preloadCaller(); b.replaceWith(soundButton()); }
    else if (a === 'exit') this.onExit(); // das Match ist gespeichert und lässt sich fortsetzen
  }

  // Tastatur am Rechner: Ziffern, Rücktaste, Eingabetaste (nur „Gesamt“)
  key(e) {
    if (this.show && e.key === 'Enter' && !document.querySelector('.infopop')) { e.preventDefault(); stopCall(); this.endShow(); return; }
    if (this.show) return;
    if (this.input !== 'zahl' || !this.m || this.m.finished || this.m.turn.darts.length || document.querySelector('.infopop')) return;
    if (/^\d$/.test(e.key)) this.padTotal(e.key);
    else if (e.key === 'Backspace') this.padTotal('back');
    else if (e.key === 'Enter') { e.preventDefault(); this.submitTotal(); }
  }

  // ---- Darstellung ------------------------------------------------------------

  render() {
    if (!this.m) return this.renderStart();
    const m = this.m;
    // Während der Gegner gezeigt wird, steht überall der Stand vor seiner Aufnahme (gerechnet ist sie schon)
    const sh = this.show;
    const v = sh?.visits[sh.i];
    const hide = sh ? sh.visits.length - sh.i : 0;
    const now = v ? v.before : { remaining: [...m.remaining], legs: m.legs, sets: m.sets, starter: m._legStarter() };
    const over = m.finished && !sh;
    const [sMe, sOpp] = hide ? computeStats(m.turns.slice(0, -hide), 2) : m.stats; // nur abgeschlossene Aufnahmen: eine halbe Aufnahme würde den Average verzerren
    const feed = hide ? this.feed.slice(0, -hide) : this.feed;
    const rest = now.remaining[0];
    const mine = !sh && m.current === 0 && !m.finished;
    const f = m.format;
    const starter = (p) => (!over && now.starter === p ? ' <u title="Anwurf">●</u>' : '');
    // Spielstand je Spieler neben dem Namen, wie auf der Tafel: Sätze (falls gespielt) und Legs
    const won = (p) => `<i class="won">${f.setsToWin > 1 ? `<em>Sätze</em>${now.sets[p]}` : ''}<em>Legs</em>${now.legs[p]}</i>`;
    const names = [this.solo ? `Leg ${Math.min(m.legs[0] + 1, f.legsToWinSet)} von ${f.legsToWinSet}` : `Du${starter(0)}`, `${esc(this.oppName)}${starter(1)}`];
    const way = this.way();
    const o = (v) => (this.solo ? '' : `<td>${v}</td>`);
    this.root.innerHTML = `
      <main class="real">
        <header class="chead">
          <div><h1>${this.solo ? `Testphase ${info('Ohne Gegner: Du wirfst jedes Leg in Ruhe zu Ende, so kommen sichere Doppelversuche zusammen. Zähle jeden Dart auf ein Doppel mit (auch Fehlversuche).', 'Testphase')}` : `Du gegen ${esc(this.oppName)}`}</h1><span class="muted">${esc([this.solo ? '501, jedes Leg bis zum Finish' : this.formatText, this.oppInfo].filter(Boolean).join(' · '))}</span></div>
          <div class="actions">${soundButton().outerHTML}${over ? '' : '<button data-act="exit">Pausieren</button>'}</div>
        </header>
        <div class="rgrid">
          <section class="panel">
            <div class="rscores" ${this.solo ? 'style="grid-template-columns:1fr"' : ''}>
              <div class="rs me ${mine ? 'active' : ''}"><span>${names[0]}</span>${this.solo ? '' : won(0)}<b>${rest}</b></div>
              ${this.solo ? '' : `<div class="rs opp ${mine ? '' : 'active'}"><span>${names[1]}</span>${won(1)}<b>${now.remaining[1]}</b></div>`}
            </div>
            ${sh ? this.showBox() : over ? this.resultBox() : `
              <div class="actions modes">${MODES.map(([k, l]) => `<button class="${this.input === k ? 'primary' : ''}" aria-pressed="${this.input === k}" data-act="mode-${k}">${l}</button>`).join('')}</div>
              ${this.input === 'zahl' ? this.entryTotal(rest, mine, way) : this.input === 'einzeln' ? this.entryFields(mine, way) : `<div class="thrown">${this.thrownSlots(way)}${this.input === 'scheibe' ? `<b id="pick" data-hint="${way ? wayHint(way) : ''}"></b>` : ''}${this.input === 'kamera' ? '' : info('Der Dart steckt genau dort, wo du tippst. Zum Korrigieren den Finger auf der Scheibe lassen und ziehen; beim Loslassen zählt der Dart. Bust, Finish und Doppelversuche erkennt die App selbst. Triple- und Doppelring sind zum Tippen breiter gezeichnet als am echten Board.', 'Scheibe')}</div>
                ${this.input === 'scheibe' ? `<div class="small-board">${boardSvg()}</div><div class="actions"><button data-act="miss" ${mine ? '' : 'disabled'}>Fehlwurf / Abpraller</button><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div>` : `<div id="camhost"></div><div class="actions"><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div>`}`}
              ${this.error ? `<p class="bad">${esc(this.error)}</p>` : ''}
              `}
          </section>
          <section class="panel">
            <h3>Verlauf</h3>
            <ul class="log feed">${[...feed].reverse().slice(0, 14).map((l) => `<li>${l}</li>`).join('') || '<li class="muted">Noch keine Aufnahme.</li>'}</ul>
          </section>
          <section class="panel">
            <h3>Statistik</h3>
            <table class="stats"><thead><tr><th></th><th>Du</th>${this.solo ? '' : `<th>${esc(this.oppName)}</th>`}</tr></thead><tbody>
              <tr><td>Average</td><td>${fmt1(sMe.avg3)}</td>${o(fmt1(sOpp.avg3))}</tr>
              <tr><td>First 9</td><td>${fmt1(sMe.first9Avg)}</td>${o(fmt1(sOpp.first9Avg))}</tr>
              <tr><td>Doppelquote</td><td>${pct(sMe.checkoutPct)} (${sMe.doubleHits}/${sMe.doubleAttempts})</td>${o(pct(sOpp.checkoutPct))}</tr>
              <tr><td>100+ / 140+ / 180</td><td>${sMe.c100} / ${sMe.c140} / ${sMe.c180}</td>${o(`${sOpp.c100} / ${sOpp.c140} / ${sOpp.c180}`)}</tr>
              <tr><td>Legs gewonnen</td><td>${sMe.legsWon}</td>${o(sOpp.legsWon)}</tr>
            </tbody></table>
          </section>
        </div>
      </main>`;
    this.root.classList.add('still'); // Auftritt nur beim ersten Bild
    this.moveScores(now.remaining);
    if (sh) { if (this.input === 'kamera') this.cam.attach(this.root.querySelector('#camhost')); return; }
    if (!m.finished && this.input === 'scheibe') this.bindBoard();
    if (!m.finished && this.input === 'kamera') this.cam.attach(this.root.querySelector('#camhost'));
  }

  /** Dart-Felder über Scheibe und Kamera: geworfene Darts, danach die Ziele des Wegs. */
  thrownSlots(way) {
    const darts = this.m.turn.darts;
    return [0, 1, 2].map((i) => {
      const on = i === darts.length ? 'on' : '';
      if (darts[i]) return `<span class="hit">${esc(fieldName(darts[i].hit.label))}</span>`;
      const step = way?.steps[i - darts.length];
      return step ? `<span class="way ${way.finish ? '' : 'setup'} ${way.fresh ? 'fresh' : ''} ${on}">${step.label}</span>` : `<span class="${on}">${i + 1}</span>`;
    }).join('');
  }

  /** Restpunkte, die sich gerade geändert haben, springen kurz an. */
  moveScores(remaining) {
    const now = [...remaining];
    const before = this.shown;
    this.shown = now;
    if (!before) return;
    this.root.querySelectorAll('.rs b').forEach((b, i) => { if (before[i] !== now[i]) b.classList.add('bump'); });
  }

  bindBoard() {
    const svg = this.root.querySelector('#board');
    if (!svg) return;
    const layer = svg.querySelector('#layer-darts');
    const way = this.way();
    if (way) svg.querySelector('#layer-way').innerHTML = wayTargetSvg(way.darts[0]);
    // Darts ohne Position (Fehlwurf-Knopf, aus „Einzeln“ übernommen) haben keinen Ort auf der Scheibe
    const darts = this.m.turn.darts;
    layer.innerHTML = darts.map((d, i) => (!d.x && !d.y && d.hit.label !== 'BULL' ? '' : dartSvg(toDisplay(d), i === darts.length - 1))).join('');
    // Der Dart liegt exakt am Berührpunkt (kein Versatz); gewertet wird beim Loslassen, bis dahin kann man ziehen.
    const label = this.root.querySelector('#pick');
    const aimLayer = svg.querySelector('#layer-aim');
    const point = (e) => fromDisplay(toBoard(svg, e)); // echte mm für Wertung und Statistik
    const show = (p) => {
      const h = hitAt(p.x, p.y);
      const q = toDisplay(p);
      aimLayer.innerHTML = `<circle cx="${q.x}" cy="${q.y}" r="3.2" fill="none" stroke="#fff" stroke-width="1.6"/><path d="M${q.x - 9} ${q.y}H${q.x + 9}M${q.x} ${q.y - 9}V${q.y + 9}" stroke="#fff" stroke-width="1.2"/>`;
      if (label) label.textContent = h.label === 'MISS' ? 'Fehlwurf' : `${h.label} · ${h.score}`;
    };
    let active = null;
    svg.style.touchAction = 'none';
    svg.addEventListener('pointerdown', (e) => {
      if (this.m.current !== 0) return;
      active = e.pointerId;
      svg.setPointerCapture(e.pointerId);
      show(point(e));
    });
    svg.addEventListener('pointermove', (e) => { if (e.pointerId === active) show(point(e)); });
    svg.addEventListener('pointerup', (e) => {
      if (e.pointerId !== active) return;
      active = null;
      const p = point(e);
      this.dart(hitAt(p.x, p.y), p.x, p.y);
    });
    svg.addEventListener('pointercancel', () => { active = null; aimLayer.innerHTML = ''; if (label) label.textContent = ''; });
  }

  /** Der Gegner ist am Board: seine Darts erscheinen einzeln (showDart). Die Kamera läuft unsichtbar weiter. */
  showBox() {
    return `<div class="thrown">${[0, 1, 2].map((i) => `<span class="${i ? '' : 'on'}">${i + 1}</span>`).join('')}<b id="pick"></b></div>
      <div class="small-board watch">${boardSvg(`${this.oppName} wirft`)}</div>
      <div class="actions"><button class="ghost" data-act="skip">Überspringen</button></div>${this.input === 'kamera' ? '<div id="camhost" hidden></div>' : ''}`;
  }

  renderStart() {
    this.root.innerHTML = `
      <main class="real">
        <header class="chead"><div><h1>Du gegen ${esc(this.oppName)}</h1><span class="muted">${esc(this.formatText)} · ${esc(this.oppInfo)}</span></div><div class="actions"><button data-act="exit">Zurück</button></div></header>
        <section class="panel start">
          <h3>Wer beginnt? ${info('Bull-Off oder Münzwurf am Board. Danach wechselt der Anwurf jedes Leg.', 'Anwurf')}</h3>
          <div class="actions"><button class="primary" data-act="first-me">Ich beginne</button><button data-act="first-opp">${esc(this.oppName)} beginnt</button></div>
        </section>
      </main>`;
  }

  resultBox() {
    const m = this.m;
    const won = m.winner === 0;
    const acts = `<div class="actions"><button class="primary big" data-act="book">Ergebnis übernehmen</button><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Korrigieren</button></div>`;
    if (this.solo) return `<div class="result up"><h3>${m.legs[0]} Legs geschafft ${info('Aus diesen Legs berechnet die App deine Startwerte: Average und Doppelquote.', 'Testphase')}</h3>${acts}</div>`;
    return `<div class="result ${won ? 'up' : 'bad'}"><h3>${won ? 'Du gewinnst' : `${esc(this.oppName)} gewinnt`}${m.format.setsToWin > 1 ? ` ${m.sets[0]}:${m.sets[1]} Sätze` : ` ${m.legs[0]}:${m.legs[1]} Legs`}</h3>
      ${acts}</div>`;
  }
}

const wayHint = (w) => (w.finish ? (w.fresh ? 'Neuer Weg' : 'Dein Weg') : `Stell dir ${w.leave}`);
/** Weg im Anzeigefeld der Gesamteingabe, solange noch nichts eingetippt ist. */
const wayBar = (w) => `<span class="waybar"><small>${wayHint(w)}</small><span>${w.steps.map((s) => `<b class="${w.finish ? '' : 'setup'} ${s.last ? 'last' : ''}">${s.label}</b>`).join('<i>›</i>')}</span></span>`;

/** Ton an/aus im Match. */
function soundButton() {
  const { on } = soundPrefs();
  const b = document.createElement('button');
  b.className = 'sndbtn';
  b.dataset.act = 'sound';
  b.setAttribute('aria-label', on ? 'Ton ausschalten' : 'Ton einschalten');
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/>${on ? '<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>' : '<path d="M16 9.5l5 5M21 9.5l-5 5"/>'}</svg>`;
  return b;
}

export const formatText = (f) => (f.setsToWin > 1 ? `${f.setsToWin} Gewinnsätze zu ${f.legsToWinSet} Legs${f.twoClear ? ', Entscheidungssatz mit zwei Legs Vorsprung' : ''}` : `erster auf ${f.legsToWinSet} Legs`);
