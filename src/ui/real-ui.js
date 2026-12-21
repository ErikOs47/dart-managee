// Real-Life-Match: Du wirfst am echten Board und tippst deine Aufnahmen ein, der Gegner wirft im Modell.
// Alle Regeln liegen in core/reallife.js (RealMatch); die Ansicht sammelt nur Eingaben.
import { RealMatch } from '../core/reallife.js';
import { checkoutRoute } from '../core/checkout.js';
import { hitAt } from '../core/board.js';
import { boardSvg, toBoard, VIEW } from './board-svg.js';
import { CameraController } from './camera-ui.js';
import { keepAwake } from './wakelock.js';
import { esc, fmt1, info } from './dom.js';

export const REAL_SAVE_KEY = 'darts:realmatch';
const UNDO_DEPTH = 24;
// Mit einem Dart erzielbare Punkte (0 = Fehlwurf)
const DART_OK = new Set([0, 25, 50]);
for (let n = 1; n <= 20; n++) for (const f of [1, 2, 3]) DART_OK.add(n * f);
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

  // ---- Zahleneingabe per Tastenfeld (keine Bildschirmtastatur) ----------------

  resetEntry() { this.slots = ['', '', '']; this.slot = 0; this.dtries = 0; }

  /** Rest nach jedem Dart, Status und die an die Logik zu übergebende Aufnahme. */
  calcEntry() {
    const rest = this.m.remaining[0];
    let r = rest; let status = 'open'; let finishDart = 0; let sum = 0; let invalid = '';
    const after = [];
    this.slots.forEach((t, i) => {
      if (t === '') { after.push(null); return; }
      const v = Number(t);
      if (!DART_OK.has(v)) { invalid = invalid || `${v} ist mit einem Dart nicht möglich`; after.push(null); return; }
      if (status !== 'open') { after.push(null); return; }
      r -= v; sum += v;
      if (r < 0 || r === 1) status = 'bust';
      else if (r === 0) { status = 'finish'; finishDart = i + 1; }
      after.push(status === 'bust' ? null : r);
    });
    return { rest, after, status, finishDart, sum, left: status === 'bust' ? rest : r, invalid };
  }

  pad(k) {
    const cur = this.slots[this.slot];
    if (k === 'back') {
      if (cur !== '') this.slots[this.slot] = cur.slice(0, -1);
      else if (this.slot > 0) { this.slot -= 1; this.slots[this.slot] = ''; }
    } else if (k === 'next') {
      if (this.slot < 2) this.slot += 1;
    } else {
      let buf = cur + k;
      if (buf.length > 2 || Number(buf) > 60 || (cur === '0')) buf = k;
      this.slots[this.slot] = buf;
      // Ziffern, die keine zweite Stelle mehr zulassen (0, 7–9, zweistellig), springen automatisch weiter
      if ((buf.length === 2 || Number(buf) === 0 || Number(buf) >= 7) && this.slot < 2) this.slot += 1;
    }
    this.error = '';
    this.render();
  }

  submitEntry() {
    if (!this.m || this.m.finished || this.m.current !== 0) return;
    const c = this.calcEntry();
    if (c.invalid) { this.error = c.invalid; this.render(); return; }
    const bust = c.status === 'bust';
    const finish = c.status === 'finish';
    const score = bust ? 0 : c.sum;
    const darts = finish ? c.finishDart : 3;
    const err = this.m.checkVisit(score, { darts });
    if (err) { this.error = err; this.render(); return; }
    this.snapshot();
    const shown = this.slots.filter((t) => t !== '').join(' · ') || '0';
    const ev = this.m.enterVisit(score, { darts, doubleTries: this.dtries });
    this.feed.push(`<b class="me">Du</b>: ${esc(shown)} = ${bust ? `${c.sum} → Bust` : finish ? `Finish ${score} mit ${darts} ${darts === 1 ? 'Dart' : 'Darts'}` : score}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
    this.error = '';
    this.resetEntry();
    this.afterHuman();
    this.save();
    this.render();
  }

  entryPad(rest, mine) {
    const c = this.calcEntry();
    const slots = this.slots.map((t, i) => {
      const bad = t !== '' && !DART_OK.has(Number(t));
      const cls = ['dslot', i === this.slot ? 'on' : '', bad ? 'bad' : ''].join(' ');
      const rs = c.after[i];
      return `<button class="${cls}" data-act="slot" data-i="${i}"><small>Dart ${i + 1}</small><b>${t === '' ? '–' : t}</b><em>${rs === null || rs === undefined ? '' : rs === 0 ? 'Finish' : rs}</em></button>`;
    }).join('');
    const sumTxt = c.status === 'bust' ? '<b class="bad">Bust</b>' : c.status === 'finish' ? '<b class="up">Finish!</b>' : `<b>${c.left}</b>`;
    const dt = rest <= 170 ? `<div class="dtries"><span>Darts auf Doppel ${info('Zähle jeden Dart, der auf ein Doppel ging, auch Fehlversuche. Das fließt in deine Doppelquote ein.', 'Doppelversuche')}</span>${[0, 1, 2, 3].map((n) => `<button class="${this.dtries === n ? 'primary' : 'ghost'}" data-act="dtries" data-n="${n}">${n}</button>`).join('')}</div>` : '';
    const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((k) => `<button data-act="pad" data-k="${k}">${k}</button>`).join('');
    return `<div class="dslots">${slots}</div>
      <div class="dsum"><span>Aufnahme <b>${c.sum}</b></span><span>Rest <i>${rest}</i> → ${sumTxt}</span></div>
      ${dt}
      <div class="keypad">${keys}<button class="ghost" data-act="pad" data-k="back" aria-label="Löschen">⌫</button><button data-act="pad" data-k="0">0</button><button class="ghost" data-act="pad" data-k="next" aria-label="Nächster Dart">→</button></div>
      <div class="actions"><button class="primary big" data-act="confirm" ${mine && !c.invalid ? '' : 'disabled'}>Weiter ✓</button><button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button></div>`;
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
    else if (a === 'pad') this.pad(b.dataset.k);
    else if (a === 'slot') { this.slot = Number(b.dataset.i); this.render(); }
    else if (a === 'dtries') { this.dtries = Number(b.dataset.n); this.render(); }
    else if (a === 'confirm') this.submitEntry();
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
              <div class="actions modes">${[['zahl', 'Zahl eintippen'], ['scheibe', 'Scheibe antippen'], ['kamera', 'Kamera']].map(([k, l]) => `<button class="${this.input === k ? 'primary' : ''}" data-act="mode-${k}">${l}</button>`).join('')}</div>
              ${route ? `<p class="route">Dein Finish: ${esc(route)}</p>` : ''}
              ${this.input === 'zahl' ? this.entryPad(rest, mine) : `<p class="small">Aufnahme: <b>${esc(m.turn.darts.map((d) => d.hit.label).join(' · ') || '–')}</b> <span class="muted">(Dart ${Math.min(3, m.turn.darts.length + 1)} von 3)</span></p>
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
      c.setAttribute('cx', d.x); c.setAttribute('cy', d.y); c.setAttribute('r', 3.5); c.setAttribute('fill', '#4cc9f0'); c.setAttribute('stroke', '#fff'); c.setAttribute('stroke-width', 1);
      layer.appendChild(c);
    }
    // Der Dart liegt exakt am Berührpunkt (kein Versatz); gewertet wird beim Loslassen, bis dahin kann man ziehen.
    const label = this.root.querySelector('#pick');
    const aimLayer = svg.querySelector('#layer-aim');
    const point = (e) => toBoard(svg, e);
    const show = (p) => {
      const h = hitAt(p.x, p.y);
      aimLayer.innerHTML = `<circle cx="${p.x}" cy="${p.y}" r="3.2" fill="none" stroke="#f9c74f" stroke-width="1.6"/><path d="M${p.x - 9} ${p.y}H${p.x + 9}M${p.x} ${p.y - 9}V${p.y + 9}" stroke="#f9c74f" stroke-width="1.2"/>`;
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
