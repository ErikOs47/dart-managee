// Real-Life-Match: Du wirfst am echten Board und tippst deine Aufnahmen ein, der Gegner wirft im Modell.
// Alle Regeln liegen in core/reallife.js (RealMatch); die Ansicht sammelt nur Eingaben.
import { RealMatch } from '../core/reallife.js';
import { checkoutRoute } from '../core/checkout.js';
import { hitAt, makeHit } from '../core/board.js';
import { boardSvg, toBoard, toDisplay, fromDisplay } from './board-svg.js';
import { CameraController } from './camera-ui.js';
import { keepAwake } from './wakelock.js';
import { esc, fmt1, info } from './dom.js';

export const REAL_SAVE_KEY = 'darts:realmatch';
const UNDO_DEPTH = 24;
const INPUT_KEY = 'darts:realinput';

const routeText = (rest) => (rest <= 170 ? checkoutRoute(rest, 3)?.map((s) => s.label).join(' · ') ?? '' : '');
const pct = (v) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)} %`);

export class RealMatchView {
  /**
   * match: laufendes RealMatch oder null (dann wird zuerst gefragt, wer beginnt; `build(first)` erzeugt es).
   * meta wird mit dem Spielstand gespeichert (Rückkehr nach Neuladen).
   */
  constructor(root, { solo = false, match = null, build, oppName, oppInfo = '', formatText = '', onExit, onFinished, meta = null, feed = [] }) {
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
    this.resetEntry();
    this.input = (() => { try { return localStorage.getItem(INPUT_KEY) || 'scheibe'; } catch { return 'zahl'; } })();
    keepAwake(true);
    this.cam = new CameraController({ onDart: (hit, x, y) => this.dart(hit, x, y) });
    this.error = '';
    this.feed = [...feed]; // Textzeilen der letzten Aufnahmen
    this.reported = false;
    this.onClick = (e) => this.click(e);
    root.addEventListener('click', this.onClick);
    if (solo && !this.m) this.m = this.build(0);
    this.render();
  }

  destroy() {
    keepAwake(false);
    this.cam.stop();
    this.root.removeEventListener('click', this.onClick);
    this.root.innerHTML = '';
  }

  // ---- Ablauf ----------------------------------------------------------------

  start(first) {
    this.m = this.build(first);
    this.afterHuman(); // beginnt der Gegner, wirft er sofort
    this.save();
    this.render();
  }

  snapshot() {
    this.history.push({ m: JSON.stringify(this.m.toJSON()), feed: [...this.feed] });
    if (this.history.length > UNDO_DEPTH) this.history.shift();
  }

  undo() {
    const h = this.history.pop();
    if (!h) return;
    this.m = RealMatch.fromJSON(JSON.parse(h.m));
    this.feed = h.feed;
    this.error = '';
    this.resetEntry();
    this.reported = false;
    this.save();
    this.render();
  }

  // Nach einer Eingabe des Menschen (oder zu Beginn): Gegneraufnahmen bis der Mensch wieder dran ist
  afterHuman() {
    const m = this.m;
    for (const v of m.runOpponent()) {
      const labels = v.darts.map((d) => d.hit.label).join(' · ');
      this.feed.push(`<b class="opp">${esc(this.oppName)}</b>: ${esc(labels)} = ${v.turn.score}${v.turn.bust ? ' (Bust)' : ''}${v.legWon ? ' · <b>Leg für ihn</b>' : ''}`);
    }
  }

  setInput(mode) {
    this.input = mode;
    this.resetEntry();
    try { localStorage.setItem(INPUT_KEY, mode); } catch { /* gesperrt */ }
    if (mode !== 'kamera') this.cam.detach();
    this.render();
  }

  /** Ein einzelner Dart des Menschen (Scheibe angetippt oder Kamera bestätigt). */
  dart(hit, x = 0, y = 0) {
    const m = this.m;
    if (!m || m.finished || m.current !== 0) return;
    this.snapshot();
    const ev = m.enterDart(hit, { x, y });
    if (ev.turnEnded) {
      const t = ev.turn;
      this.feed.push(`<b class="me">Du</b>: ${esc(t.darts.map((d) => d.hit.label).join(' · '))} = ${t.score}${t.bust ? ' (Bust)' : ''}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
      this.afterHuman();
    }
    this.error = '';
    this.save();
    this.render();
  }

  // ---- Eingabe ohne Bildschirmtastatur: Gesamt (Tastenfeld) und Einzeln (Felder) ----

  resetEntry() { this.tot = ''; this.fdarts = 3; this.dtries = 0; this.picks = []; this.mult = 1; }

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
    this.error = '';
    this.render();
  }

  submitTotal() {
    const m = this.m;
    if (!m || m.finished || m.current !== 0 || this.tot === '') return;
    const c = this.calcTotal();
    if (c.err) { this.error = c.err; this.render(); return; }
    const score = c.n;
    const darts = c.status === 'finish' ? this.fdarts : 3;
    this.snapshot();
    const ev = m.enterVisit(score, { darts, doubleTries: this.dtries });
    this.feed.push(`<b class="me">Du</b>: ${c.status === 'bust' ? `${score} → Bust` : c.status === 'finish' ? `Finish ${score} mit ${darts} ${darts === 1 ? 'Dart' : 'Darts'}` : score}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
    this.done();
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
    if (seg === 'back') { this.picks.pop(); this.render(); return; }
    if (this.calcPicks().full) return;
    this.picks.push(makeHit(seg === 'bull' || seg === 'outer' || seg === 'miss' ? seg : Number(seg), this.mult));
    this.mult = 1; // nach jedem Dart zurück auf Single
    this.error = '';
    this.render();
  }

  submitPicks() {
    const m = this.m;
    if (!m || m.finished || m.current !== 0) return;
    this.snapshot();
    const queue = [...this.picks];
    let ev = null;
    while (!m.finished && m.current === 0) {
      ev = m.enterDart(queue.shift() ?? makeHit('miss'));
      if (ev.turnEnded) break;
    }
    const t = ev.turn;
    this.feed.push(`<b class="me">Du</b>: ${esc(t.darts.map((d) => d.hit.label).join(' · '))} = ${t.score}${t.bust ? ' (Bust)' : ''}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
    this.done();
  }

  done() {
    this.error = '';
    this.resetEntry();
    this.afterHuman();
    this.save();
    this.render();
  }

  dtriesRow(rest) {
    return rest <= 170 ? `<div class="dtries"><span>Darts auf Doppel ${info('Zähle jeden Dart, der auf ein Doppel ging, auch Fehlversuche. Das fließt in deine Doppelquote ein.', 'Doppelversuche')}</span>${[0, 1, 2, 3].map((n) => `<button class="${this.dtries === n ? 'primary' : 'ghost'}" data-act="dtries" data-n="${n}">${n}</button>`).join('')}</div>` : '';
  }

  confirmRow(ok) {
    return `<div class="actions"><button class="primary big" data-act="confirm" ${ok ? '' : 'disabled'}>Weiter ✓</button><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div>`;
  }

  entryTotal(rest, mine) {
    if (this.m.turn.darts.length) return `<p class="muted small">Diese Aufnahme hat schon einzelne Darts. Bitte mit „Einzeln“ oder „Scheibe“ zu Ende eingeben.</p>`;
    const c = this.calcTotal();
    const res = c.status === 'bust' ? '<b class="bad">Bust</b>' : c.status === 'finish' ? '<b class="up">Finish!</b>' : `<b>${c.left}</b>`;
    const fin = c.status === 'finish' ? `<div class="dtries"><span>Darts bis Finish</span>${[1, 2, 3].map((n) => `<button class="${this.fdarts === n ? 'primary' : 'ghost'}" data-act="fdarts" data-n="${n}">${n}</button>`).join('')}</div>` : '';
    const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((k) => `<button data-act="padt" data-k="${k}">${k}</button>`).join('');
    return `<div class="tdisp ${c.err ? 'bad' : ''}"><small>Aufnahme</small><b>${this.tot === '' ? '–' : this.tot}</b></div>
      <div class="dsum"><span>${c.err ? `<span class="bad">${esc(c.err)}</span>` : ''}</span><span>Rest <i>${rest}</i> → ${res}</span></div>
      ${fin}${this.dtriesRow(rest)}
      <div class="keypad">${keys}<button class="ghost" data-act="padt" data-k="back" aria-label="Löschen">⌫</button><button data-act="padt" data-k="0">0</button><span></span></div>
      ${this.confirmRow(mine && this.tot !== '' && !c.err)}`;
  }

  entryFields(rest, mine) {
    const c = this.calcPicks();
    const slots = [0, 1, 2].map((i) => {
      if (i >= c.room) return `<div class="dslot off"><small>Dart ${i + 1}</small><b>✓</b><em></em></div>`;
      const h = this.picks[i];
      const on = i === this.picks.length && !c.full;
      const rs = c.after[i];
      const lab = h ? (h.label === 'MISS' ? 'Miss' : h.label) : '–';
      return `<div class="dslot ${on ? 'on' : ''} ${h && rs === null ? 'bad' : ''}"><small>Dart ${i + 1}</small><b>${lab}</b><em>${h ? (rs === null ? 'Bust' : rs === 0 ? 'Finish' : rs) : ''}</em></div>`;
    }).join('');
    const res = c.status === 'bust' ? '<b class="bad">Bust</b>' : c.status === 'finish' ? '<b class="up">Finish!</b>' : `<b>${c.left}</b>`;
    const mults = [[1, 'Single'], [2, 'Double'], [3, 'Triple']].map(([v, l]) => `<button class="${this.mult === v ? 'primary' : 'ghost'} m${v}" data-act="mult" data-n="${v}">${l}</button>`).join('');
    const dis = c.full ? 'disabled' : '';
    const nums = Array.from({ length: 20 }, (_, i) => `<button data-act="seg" data-s="${i + 1}" ${dis}>${i + 1}</button>`).join('');
    return `<div class="dslots">${slots}</div>
      <div class="dsum"><span>Aufnahme <b>${c.sum}</b></span><span>Rest <i>${rest}</i> → ${res}</span></div>
      <div class="mults">${mults}</div>
      <div class="segpad">${nums}
        <button data-act="seg" data-s="outer" ${dis}>25</button><button data-act="seg" data-s="bull" ${dis}>Bull</button><button class="ghost" data-act="seg" data-s="miss" ${dis}>Miss</button><button class="ghost" data-act="seg" data-s="back" aria-label="Letzten Dart löschen" ${this.picks.length ? '' : 'disabled'}>⌫</button></div>
      ${this.confirmRow(mine)}`;
  }

  save() {
    try {
      if (!this.m || this.m.finished) localStorage.removeItem(REAL_SAVE_KEY);
      else localStorage.setItem(REAL_SAVE_KEY, JSON.stringify({ match: this.m.toJSON(), meta: this.meta, feed: this.feed.slice(-30) }));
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
    else if (a === 'fdarts') { this.fdarts = Number(b.dataset.n); this.render(); }
    else if (a === 'dtries') { this.dtries = Number(b.dataset.n); this.render(); }
    else if (a === 'confirm') { if (this.input === 'einzeln') this.submitPicks(); else this.submitTotal(); }
    else if (a === 'exit') {
      if (!this.m || this.m.finished || confirm('Das Match bleibt gespeichert und lässt sich später fortsetzen. Zurück?')) this.onExit();
    } else if (a === 'done') this.onExit();
  }

  // ---- Darstellung ------------------------------------------------------------

  render() {
    if (!this.m) return this.renderStart();
    const m = this.m;
    const [sMe, sOpp] = m.stats; // nur abgeschlossene Aufnahmen: eine halbe Aufnahme würde den Average verzerren
    const rest = m.remaining[0];
    const mine = m.current === 0 && !m.finished;
    const f = m.format;
    const legs = `${m.legs[0]} : ${m.legs[1]}`;
    const setsLine = this.solo ? `Testphase: Leg ${Math.min(m.legNumber + 1, f.legsToWinSet)} von ${f.legsToWinSet}` : f.setsToWin > 1 ? `Sätze ${m.sets[0]} : ${m.sets[1]} · Legs ${legs}` : `Legs ${legs}`;
    const route = routeText(rest);
    const starter = m._legStarter();
    const o = (v) => (this.solo ? '' : `<td>${v}</td>`);
    if (m.finished && !this.reported) { this.reported = true; this.save(); this.onFinished?.(m); }
    this.root.innerHTML = `
      <main class="real">
        <header class="chead">
          <div><h1>${this.solo ? 'Testphase' : `Du gegen ${esc(this.oppName)}`}</h1><span class="muted">${esc(this.formatText)} · ${esc(this.oppInfo)}</span></div>
          <div class="actions"><button data-act="exit">${m.finished ? 'Weiter' : 'Pausieren'}</button></div>
        </header>
        <div class="rgrid">
          <section class="panel">
            <h3>${setsLine}${this.solo ? info('Ohne Gegner: Du wirfst jedes Leg in Ruhe zu Ende, so kommen sichere Doppelversuche zusammen. Zähle jeden Dart auf ein Doppel mit (auch Fehlversuche).', 'Testphase') : ''}</h3>
            <div class="rscores" ${this.solo ? 'style="grid-template-columns:1fr"' : ''}>
              <div class="rs me ${mine ? 'active' : ''}"><span>Du${!this.solo && starter === 0 ? ' · Anwurf' : ''}</span><b>${rest}</b></div>
              ${this.solo ? '' : `<div class="rs opp ${mine ? '' : 'active'}"><span>${esc(this.oppName)}${starter === 1 ? ' · Anwurf' : ''}</span><b>${m.remaining[1]}</b></div>`}
            </div>
            ${m.finished ? this.resultBox() : `
              <div class="actions modes">${[['zahl', 'Gesamt'], ['einzeln', 'Einzeln'], ['scheibe', 'Scheibe'], ['kamera', 'Kamera']].map(([k, l]) => `<button class="${this.input === k ? 'primary' : ''}" data-act="mode-${k}">${l}</button>`).join('')}</div>
              ${route ? `<p class="route">Dein Finish: ${esc(route)}</p>` : ''}
              ${this.input === 'zahl' ? this.entryTotal(rest, mine) : this.input === 'einzeln' ? this.entryFields(rest, mine) : `<p class="small">Aufnahme: <b>${esc(m.turn.darts.map((d) => d.hit.label).join(' · ') || '–')}</b> <span class="muted">(Dart ${Math.min(3, m.turn.darts.length + 1)} von 3)</span></p>
                ${this.input === 'scheibe' ? `<div id="pick" class="pick">Tippe auf das Feld</div><div class="small-board">${boardSvg()}</div><div class="actions"><button data-act="miss" ${mine ? '' : 'disabled'}>Fehlwurf / Abpraller</button><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div><p class="muted small">Der Dart steckt genau dort, wo du tippst. Zum Nachkorrigieren Finger auf der Scheibe lassen und ziehen, beim Loslassen zählt der Dart. Bust, Finish und Doppelversuche erkennt die App selbst.</p>` : `<div id="camhost"></div><div class="actions"><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div>`}`}
              ${this.error ? `<p class="bad">${esc(this.error)}</p>` : ''}
              `}
          </section>
          <section class="panel">
            <h3>Verlauf</h3>
            <ul class="log feed">${[...this.feed].reverse().slice(0, 14).map((l) => `<li>${l}</li>`).join('') || '<li class="muted">Noch keine Aufnahme.</li>'}</ul>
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
    if (!m.finished && this.input === 'scheibe') this.bindBoard();
    if (!m.finished && this.input === 'kamera') this.cam.attach(this.root.querySelector('#camhost'));
  }

  bindBoard() {
    const svg = this.root.querySelector('#board');
    if (!svg) return;
    const ns = 'http://www.w3.org/2000/svg';
    const layer = svg.querySelector('#layer-darts');
    for (const d of this.m.turn.darts) {
      if (!d.x && !d.y && d.hit.label === 'MISS') continue;
      const c = document.createElementNS(ns, 'circle');
      const q0 = toDisplay(d);
      c.setAttribute('cx', q0.x); c.setAttribute('cy', q0.y); c.setAttribute('r', 3.5); c.setAttribute('fill', '#4cc9f0'); c.setAttribute('stroke', '#fff'); c.setAttribute('stroke-width', 1);
      layer.appendChild(c);
    }
    // Der Dart liegt exakt am Berührpunkt (kein Versatz); gewertet wird beim Loslassen, bis dahin kann man ziehen.
    const label = this.root.querySelector('#pick');
    const aimLayer = svg.querySelector('#layer-aim');
    const point = (e) => fromDisplay(toBoard(svg, e)); // echte mm für Wertung und Statistik
    const show = (p) => {
      const h = hitAt(p.x, p.y);
      const q = toDisplay(p);
      aimLayer.innerHTML = `<circle cx="${q.x}" cy="${q.y}" r="3.2" fill="none" stroke="#f9c74f" stroke-width="1.6"/><path d="M${q.x - 9} ${q.y}H${q.x + 9}M${q.x} ${q.y - 9}V${q.y + 9}" stroke="#f9c74f" stroke-width="1.2"/>`;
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
    svg.addEventListener('pointercancel', () => { active = null; aimLayer.innerHTML = ''; if (label) label.textContent = 'Tippe auf das Feld'; });
  }

  renderStart() {
    this.root.innerHTML = `
      <main class="real">
        <header class="chead"><div><h1>Du gegen ${esc(this.oppName)}</h1><span class="muted">${esc(this.formatText)} · ${esc(this.oppInfo)}</span></div><div class="actions"><button data-act="done">Zurück</button></div></header>
        <section class="panel">
          <h3>Anwurf</h3>
          <p>Stell dich ans Board. Wer wirft im ersten Leg zuerst (Bull-Off, Münzwurf)? Danach wechselt der Anwurf jedes Leg.</p>
          <div class="actions"><button class="primary" data-act="first-me">Ich beginne</button><button data-act="first-opp">${esc(this.oppName)} beginnt</button></div>
        </section>
      </main>`;
  }

  resultBox() {
    const m = this.m;
    const won = m.winner === 0;
    if (this.solo) return `<div class="result up"><h3>${m.legs[0]} Legs geschafft ${info('Die Testphase ist abgeschlossen: deine Startwerte stehen im Logbuch.', 'Testphase')}</h3><div class="actions"><button class="primary" data-act="done">Weiter</button></div></div>`;
    return `<div class="result ${won ? 'up' : 'bad'}"><h3>${won ? 'Du gewinnst' : `${esc(this.oppName)} gewinnt`}${m.format.setsToWin > 1 ? ` ${m.sets[0]}:${m.sets[1]} Sätze` : ` ${m.legs[0]}:${m.legs[1]} Legs`}</h3>
      <div class="actions"><button class="primary" data-act="done">Weiter</button></div></div>`;
  }
}

export const formatText = (f) => (f.setsToWin > 1 ? `${f.setsToWin} Gewinnsätze zu ${f.legsToWinSet} Legs${f.twoClear ? ', Entscheidungssatz mit zwei Legs Vorsprung' : ''}` : `erster auf ${f.legsToWinSet} Legs`);
