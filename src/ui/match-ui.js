// Matchansicht: Scheibe, Zielwahl, Trefferchancen, KI-Gegner, Auto-Simulation.
// Die Oberfläche steuert nur; alle Regeln und Würfe laufen in core/.
import { hitAt } from '../core/board.js';
import { makeSpec, targetPoint, snapPoint } from '../core/targets.js';
import { analyzeAim } from '../core/throw.js';
import { chooseAim } from '../core/ai.js';
import { checkoutRoute } from '../core/checkout.js';
import { boardSvg, toBoard, VIEW } from './board-svg.js';
import { esc, fmt1, pct } from './dom.js';

const SPEEDS = { slow: 1000, normal: 520, fast: 140, instant: 0 };
const QUICK = ['T20', 'T19', 'T18', 'T17', 'T16', 'T15', 'D20', 'D16', 'D10', 'D8', 'BULL', '25'];
const COLORS = ['#4cc9f0', '#f9c74f'];
export const SAVE_KEY = 'darts:match';

function specFromLabel(l) {
  if (l === 'BULL') return makeSpec('B');
  if (l === '25') return makeSpec('OB');
  return makeSpec(l[0], Number(l.slice(1)));
}

const formWord = (f) => (f <= -6 ? 'sehr schwach' : f <= -2.5 ? 'schwach' : f < 2.5 ? 'normal' : f < 6 ? 'gut' : 'sehr gut');

export class MatchView {
  constructor(root, match, { human = 0, onExit, onRematch, onFinished, meta = null } = {}) {
    this.root = root;
    this.m = match;
    this.human = human;
    this.onExit = onExit;
    this.onRematch = onRematch;
    this.onFinished = onFinished; // einmal nach Matchende: (match, human) → z. B. Erfahrung/Erschöpfung buchen
    this.meta = meta;             // wird mit dem Spielstand gespeichert (z. B. { career: true })
    this.reported = false;
    this.opts = { snap: true, help: true, speed: 'normal' };
    this.aim = null;
    this.analysis = null;
    this.autoMode = null; // null | 'turn' | 'leg' | 'match'
    this.shown = [];
    this.prev = [];
    this.timer = null;
    this.bannerTimer = null;
    this.dead = false;
    this.mount();
    this.setDefaultAim();
    this.refresh();
    this.schedule();
  }

  // ---- Aufbau ----------------------------------------------------------------

  mount() {
    this.root.innerHTML = `
      <div class="match">
        <section class="col score" id="score"></section>
        <section class="col stage">
          <div class="boardwrap">${boardSvg()}<div id="banner" class="banner" aria-live="assertive"></div></div>
          <div id="hover" class="hover">Zeiger: –</div>
        </section>
        <section class="col side" id="side"></section>
      </div>
      <div id="end" class="end" hidden></div>`;
    this.svg = this.root.querySelector('#board');
    this.svg.addEventListener('click', (e) => this.onBoardClick(e));
    this.svg.addEventListener('pointermove', (e) => this.onBoardMove(e));
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('change', (e) => this.onChange(e));
    this.keyHandler = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keyHandler);
  }

  destroy() {
    this.dead = true;
    clearTimeout(this.timer);
    clearTimeout(this.bannerTimer);
    document.removeEventListener('keydown', this.keyHandler);
  }

  // ---- Zustand ---------------------------------------------------------------

  get humanTurn() { return !this.m.finished && this.m.current === this.human && !this.autoMode; }
  isAI() { return !this.m.finished && (this.m.current !== this.human || this.autoMode); }
  name(p) { return this.m.players[p].name; }

  setDefaultAim() {
    if (this.m.finished) return;
    const s = chooseAim(this.m, this.human);
    this.aim = s.point;
  }

  analyze() {
    if (!this.humanTurn || !this.aim) { this.analysis = null; return; }
    const h = this.human;
    this.analysis = analyzeAim(this.m.players[h], this.aim, this.m.contextFor(h), { remaining: this.m.remaining[h] });
  }

  // ---- Eingaben --------------------------------------------------------------

  onBoardClick(e) {
    if (!this.humanTurn) return;
    const p = toBoard(this.svg, e);
    const snapped = this.opts.snap ? snapPoint(hitAt(p.x, p.y)) : null;
    this.aim = snapped ?? p;
    this.refresh();
  }

  onBoardMove(e) {
    const p = toBoard(this.svg, e);
    const h = hitAt(p.x, p.y);
    this.root.querySelector('#hover').textContent = `Zeiger: ${h.label}${h.score ? ` (${h.score})` : ''}`;
  }

  onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'throw') this.throwHuman();
    else if (act === 'suggest') { if (this.humanTurn) { this.aim = chooseAim(this.m, this.human).point; this.refresh(); } }
    else if (act === 'target') { if (this.humanTurn) { this.aim = targetPoint(specFromLabel(b.dataset.target)); this.refresh(); } }
    else if (act === 'sim') this.startAuto(b.dataset.mode);
    else if (act === 'stop') { this.autoMode = null; clearTimeout(this.timer); this.setDefaultAim(); this.refresh(); this.schedule(); }
    else if (act === 'exit') { this.destroy(); this.onExit?.(); }
    else if (act === 'rematch') { this.destroy(); this.onRematch?.(); }
  }

  onChange(e) {
    const t = e.target;
    if (t.id === 'opt-snap') this.opts.snap = t.checked;
    else if (t.id === 'opt-help') { this.opts.help = t.checked; this.refresh(); }
    else if (t.id === 'opt-speed') this.opts.speed = t.value;
  }

  onKey(e) {
    if (this.dead || !this.humanTurn) return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (tag === 'BUTTON') return; // Taste wirkt dort selbst
      e.preventDefault();
      this.throwHuman();
    } else if (e.key.startsWith('Arrow') && this.aim) {
      e.preventDefault();
      const step = e.shiftKey ? 8 : 2;
      this.aim = {
        x: this.aim.x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
        y: this.aim.y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0),
      };
      this.refresh();
    }
  }

  // ---- Würfe -----------------------------------------------------------------

  throwHuman() {
    if (!this.humanTurn || !this.aim) return;
    this.doThrow(this.aim);
  }

  startAuto(mode) {
    if (this.m.finished) return;
    this.autoMode = mode;
    this.autoLeg = this.m.legNumber;
    this.autoTurns = this.m.turns.length;
    this.refresh();
    this.schedule(0);
  }

  doThrow(aim) {
    const m = this.m;
    const p = m.current;
    if (m.dartsLeft === 3) { this.prev = this.shown; this.shown = []; }
    const ev = m.throwAt(aim);
    const d = ev.dart;
    this.shown.push({ x: d.x, y: d.y, player: p, label: d.hit.label, score: d.hit.score, bust: d.bust });
    this.save();
    this.announce(ev);
    // Auto-Modus beenden, wenn das Ziel erreicht ist
    if (this.autoMode === 'turn' && ev.turnEnded) this.autoMode = null;
    if (this.autoMode === 'leg' && m.legNumber > this.autoLeg) this.autoMode = null;
    if (!this.autoMode && !m.finished && m.current === this.human) this.setDefaultAim();
    this.refresh();
    if (m.finished) { this.finish(); return; }
    this.schedule(ev.turnEnded ? 'pause' : undefined);
  }

  schedule(kind) {
    clearTimeout(this.timer);
    if (this.dead || this.m.finished || !this.isAI()) return;
    const base = SPEEDS[this.opts.speed];
    const delay = kind === 0 ? 0 : kind === 'pause' ? base * 2 : base;
    if (base === 0 && this.opts.speed === 'instant') {
      // Sofort: im Block bis zum Ende von Aufnahme/Leg bzw. bis der Mensch wieder dran ist
      this.timer = setTimeout(() => this.runInstant(), 0);
      return;
    }
    this.timer = setTimeout(() => { if (!this.dead && this.isAI()) this.doThrow(chooseAim(this.m).point); }, delay);
  }

  runInstant() {
    let guard = 0;
    while (!this.dead && this.isAI() && !this.m.finished && guard++ < 5000) {
      const turnsBefore = this.m.turns.length;
      this.doThrowQuiet(chooseAim(this.m).point);
      if (this.m.turns.length > turnsBefore && this.m.current === this.human && !this.autoMode) break;
    }
    this.refresh();
    if (this.m.finished) this.finish();
    else this.schedule();
  }

  /** Wie doThrow, aber ohne Zwischenzeichnen (für „Sofort“). */
  doThrowQuiet(aim) {
    const m = this.m;
    const p = m.current;
    if (m.dartsLeft === 3) { this.prev = this.shown; this.shown = []; }
    const ev = m.throwAt(aim);
    const d = ev.dart;
    this.shown.push({ x: d.x, y: d.y, player: p, label: d.hit.label, score: d.hit.score, bust: d.bust });
    if (this.autoMode === 'turn' && ev.turnEnded) this.autoMode = null;
    if (this.autoMode === 'leg' && m.legNumber > this.autoLeg) this.autoMode = null;
    if (!this.autoMode && !m.finished && m.current === this.human) this.setDefaultAim();
    this.save();
    this.lastQuietEvent = ev;
    if (ev.legWon || ev.matchWon) this.announce(ev);
  }

  announce(ev) {
    const n = this.name(ev.player);
    let msg = '', cls = '';
    if (ev.matchWon) { msg = `${n} gewinnt das Match!`; cls = 'win'; }
    else if (ev.setWon) { msg = `Satz an ${n}`; cls = 'win'; }
    else if (ev.legWon) {
      msg = `Leg an ${n}${ev.turn.start >= 100 ? ` · Finish ${ev.turn.start}` : ''}`; cls = 'win';
    } else if (ev.dart.bust) { msg = 'BUST'; cls = 'bust'; }
    else if (ev.turnEnded && ev.turn.score === 180) { msg = '180!'; cls = 'big'; }
    else if (ev.turnEnded && ev.turn.score >= 140) { msg = `${ev.turn.score}`; cls = 'good'; }
    if (!msg) return;
    const el = this.root.querySelector('#banner');
    el.textContent = msg;
    el.className = `banner show ${cls}`;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { el.className = 'banner'; }, 1700);
  }

  save() {
    try {
      if (this.m.finished) localStorage.removeItem(SAVE_KEY);
      else localStorage.setItem(SAVE_KEY, JSON.stringify({ match: this.m.toJSON(), human: this.human, meta: this.meta }));
    } catch { /* Speicher voll/gesperrt: Spiel läuft weiter */ }
  }

  // ---- Anzeige ---------------------------------------------------------------

  refresh() {
    if (this.dead) return;
    this.analyze();
    this.root.querySelector('#score').innerHTML = this.scoreHtml();
    this.root.querySelector('#side').innerHTML = this.sideHtml();
    this.drawBoard();
  }

  scoreHtml() {
    const m = this.m;
    const st = m.statsLive;
    const fmtLabel = m.format.setsToWin > 1 ? `Sätze: erster auf ${m.format.setsToWin} · Satz: erster auf ${m.format.legsToWinSet} Legs${m.format.twoClear ? ' · Entscheidungssatz: zwei Legs Vorsprung' : ''}` : `Erster auf ${m.format.legsToWinSet} Legs`;
    const card = (p) => {
      const active = !m.finished && m.current === p;
      const darts = active ? m.turn.darts : (m.lastTurn && m.lastTurn.player === p ? m.lastTurn.darts : []);
      const chips = [0, 1, 2].map((i) => {
        const d = darts[i];
        return `<span class="chip${d ? (d.bust ? ' bust' : '') : ' empty'}">${d ? esc(d.hit.label) : '·'}</span>`;
      }).join('');
      const route = this.opts.help && p === this.human && active && !this.autoMode ? checkoutRoute(m.remaining[p], m.dartsLeft) : null;
      const s = st[p];
      return `<div class="pcard${active ? ' active' : ''}" style="--pc:${COLORS[p]}">
        <div class="pname"><span class="dot"></span>${esc(this.name(p))}${p === this.human ? ' <em>(du)</em>' : ''}</div>
        <div class="pscore">${m.remaining[p]}</div>
        <div class="plegs">${m.format.setsToWin > 1 ? `Sätze <b>${m.sets[p]}</b> · ` : ''}Legs <b>${m.legs[p]}</b></div>
        <div class="chips">${chips}</div>
        <div class="route">${route ? `Checkout: ${route.map((r) => esc(r.label)).join(' · ')}` : '&nbsp;'}</div>
        <div class="pavg">Ø ${fmt1(s.avg3)} · Doppel ${pct(s.checkoutPct)}</div>
      </div>`;
    };
    const rows = [
      ['Ø 3 Darts', (s) => fmt1(s.avg3)],
      ['Ø erste 9', (s) => fmt1(s.first9Avg)],
      ['180', (s) => s.c180],
      ['140+', (s) => s.c140],
      ['100+', (s) => s.c100],
      ['Doppelquote', (s) => `${pct(s.checkoutPct)} (${s.doubleHits}/${s.doubleAttempts})`],
      ['Höchstes Finish', (s) => s.highestFinish || '–'],
      ['Bestes Leg', (s) => (s.bestLeg ? `${s.bestLeg} Darts` : '–')],
    ];
    const table = `<table class="stats"><thead><tr><th></th><th>${esc(this.name(0).split(' ')[0])}</th><th>${esc(this.name(1).split(' ')[0])}</th></tr></thead><tbody>${
      rows.map(([l, f]) => `<tr><td>${l}</td><td>${f(st[0])}</td><td>${f(st[1])}</td></tr>`).join('')}</tbody></table>`;
    const log = [...m.turns].slice(-6).reverse().map((t) => `<li style="--pc:${COLORS[t.player]}"><b>${esc(this.name(t.player).split(' ')[0])}</b> ${t.darts.map((d) => esc(d.hit.label)).join(' ')} = ${t.bust ? '<span class="bad">Bust</span>' : t.score}${t.checkout ? ' ✔' : ''}</li>`).join('');
    return `<div class="fmt">${esc(fmtLabel)}</div>${card(0)}${card(1)}${table}<ul class="log">${log}</ul>`;
  }

  sideHtml() {
    const m = this.m;
    if (m.finished) return '<p class="muted">Match beendet.</p>';
    const h = this.human;
    const ctx = m.contextFor(h);
    const a = this.analysis;
    const aimHit = this.aim ? hitAt(this.aim.x, this.aim.y) : null;
    const controls = this.humanTurn;
    const bars = a ? a.outcomes.slice(0, 6).map((o) => `<div class="bar"><span>${esc(o.label)}</span><i style="width:${(o.p * 100).toFixed(1)}%"></i><b>${pct(o.p)}</b></div>`).join('') : '';
    const quick = QUICK.map((l) => `<button data-act="target" data-target="${l}" ${controls ? '' : 'disabled'}>${l}</button>`).join('');
    const who = this.autoMode ? `Simulation läuft (${{ turn: 'Aufnahme', leg: 'Leg', match: 'Match' }[this.autoMode]})` : controls ? `Du wirfst · noch ${m.dartsLeft} Dart${m.dartsLeft === 1 ? '' : 's'}` : `${esc(this.name(m.current))} wirft…`;
    return `
      <div class="turnbanner">${who}</div>
      <div class="panel">
        <h3>Ziel</h3>
        <div class="aimline">${aimHit ? `<b>${esc(aimHit.label)}</b>${aimHit.score ? ` · ${aimHit.score}` : ''}` : '–'}</div>
        ${a ? `<div class="bars">${bars}</div>
        <div class="kv"><span>Ø Punkte pro Dart</span><b>${fmt1(a.expected)}</b></div>
        <div class="kv"><span>Streuung (1σ)</span><b>${fmt1(a.sigma)} × ${fmt1(a.sigmaY)} mm</b></div>
        <div class="kv"><span>Bust-Risiko</span><b class="${a.pBust > 0.25 ? 'bad' : ''}">${pct(a.pBust)}</b></div>
        <div class="kv"><span>Checkout-Chance</span><b>${pct(a.pCheckout)}</b></div>` : '<p class="muted">Gegner ist dran.</p>'}
      </div>
      <div class="panel">
        <h3>Verfassung</h3>
        <div class="kv"><span>Tagesform</span><b>${formWord(ctx.form)}</b></div>
        <div class="kv"><span>Druck</span><b><span class="meter"><i style="width:${(ctx.pressure * 100).toFixed(0)}%"></i></span></b></div>
        <div class="kv"><span>Müdigkeit</span><b>${ctx.fatigue < 1 ? 'frisch' : ctx.fatigue < 4 ? 'leicht' : 'spürbar'}</b></div>
      </div>
      <div class="quick">${quick}</div>
      <div class="actions">
        <button class="primary" data-act="throw" ${controls ? '' : 'disabled'}>Werfen <small>Leertaste</small></button>
        <button data-act="suggest" ${controls ? '' : 'disabled'}>Vorschlag</button>
      </div>
      <div class="opts">
        <label><input type="checkbox" id="opt-snap" ${this.opts.snap ? 'checked' : ''}> Auf Feldmitte einrasten</label>
        <label><input type="checkbox" id="opt-help" ${this.opts.help ? 'checked' : ''}> Checkout-Hilfe</label>
        <label>Tempo <select id="opt-speed">${Object.keys(SPEEDS).map((k) => `<option value="${k}" ${this.opts.speed === k ? 'selected' : ''}>${{ slow: 'Langsam', normal: 'Normal', fast: 'Schnell', instant: 'Sofort' }[k]}</option>`).join('')}</select></label>
      </div>
      <div class="actions sim">
        ${this.autoMode
    ? '<button data-act="stop">Simulation stoppen</button>'
    : `<button data-act="sim" data-mode="turn" ${controls ? '' : 'disabled'}>Aufnahme simulieren</button>
       <button data-act="sim" data-mode="leg" ${controls ? '' : 'disabled'}>Leg simulieren</button>
       <button data-act="sim" data-mode="match" ${controls ? '' : 'disabled'}>Match simulieren</button>`}
        <button class="ghost" data-act="exit">Match verlassen</button>
      </div>
      <p class="hint">Klick auf die Scheibe setzt dein Ziel, Pfeiltasten verschieben es (Umschalt: grob). Wohin der Dart wirklich fliegt, entscheiden Können, Form und Druck.</p>`;
  }

  drawBoard() {
    const clampPt = (x, y) => { const r = Math.hypot(x, y), max = VIEW - 6; return r > max ? [x * max / r, y * max / r] : [x, y]; };
    const dart = (d, i, faded) => {
      const [x, y] = clampPt(d.x, d.y);
      return `<g class="dart${faded ? ' faded' : ''}" style="--pc:${COLORS[d.player]}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.8"/>${faded ? '' : `<text x="${x.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle">${i + 1}</text>`}</g>`;
    };
    this.root.querySelector('#layer-prev').innerHTML = this.prev.map((d, i) => dart(d, i, true)).join('');
    this.root.querySelector('#layer-darts').innerHTML = this.shown.map((d, i) => dart(d, i, false)).join('');
    const aimEl = this.root.querySelector('#layer-aim');
    if (this.humanTurn && this.aim) {
      const { x, y } = this.aim;
      const s = this.analysis;
      aimEl.innerHTML = `${s ? `<ellipse cx="${x}" cy="${y}" rx="${s.sigma}" ry="${s.sigmaY}" class="sigma"/><ellipse cx="${x}" cy="${y}" rx="${s.sigma * 2}" ry="${s.sigmaY * 2}" class="sigma2"/>` : ''}
        <line x1="${x - 9}" y1="${y}" x2="${x + 9}" y2="${y}" class="cross"/><line x1="${x}" y1="${y - 9}" x2="${x}" y2="${y + 9}" class="cross"/>`;
    } else aimEl.innerHTML = '';
  }

  // ---- Ende ------------------------------------------------------------------

  finish() {
    this.save();
    clearTimeout(this.timer);
    if (!this.reported) { this.reported = true; this.onFinished?.(this.m, this.human); }
    const m = this.m;
    const st = m.stats;
    const end = this.root.querySelector('#end');
    const won = m.winner === this.human;
    const row = (l, f) => `<tr><td>${l}</td><td>${f(st[0])}</td><td>${f(st[1])}</td></tr>`;
    const score = m.format.setsToWin > 1 ? `${m.sets[0]} : ${m.sets[1]} Sätze` : `${m.legs[0]} : ${m.legs[1]} Legs`;
    end.hidden = false;
    end.innerHTML = `<div class="endcard">
      <h2>${won ? 'Sieg!' : 'Niederlage'}</h2>
      <p>${esc(this.name(m.winner))} gewinnt ${score}</p>
      <table class="stats"><thead><tr><th></th><th>${esc(this.name(0))}</th><th>${esc(this.name(1))}</th></tr></thead><tbody>
        ${row('Ø 3 Darts', (s) => fmt1(s.avg3))}${row('Ø erste 9', (s) => fmt1(s.first9Avg))}${row('Legs gewonnen', (s) => s.legsWon)}
        ${row('180er', (s) => s.c180)}${row('140+', (s) => s.c140)}${row('100+', (s) => s.c100)}
        ${row('Doppelquote', (s) => `${pct(s.checkoutPct)} (${s.doubleHits}/${s.doubleAttempts})`)}
        ${row('Höchstes Finish', (s) => s.highestFinish || '–')}${row('Bestes Leg', (s) => (s.bestLeg ? `${s.bestLeg} Darts` : '–'))}
        ${row('Busts', (s) => s.busts)}
      </tbody></table>
      <div class="actions"><button class="primary" data-act="rematch">Revanche</button><button data-act="exit">Zum Menü</button></div>
    </div>`;
  }
}
