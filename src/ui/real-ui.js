// Real-Life-Match: Du wirfst am echten Board und tippst deine Aufnahmen ein, der Gegner wirft im Modell.
// Alle Regeln liegen in core/reallife.js (RealMatch); die Ansicht sammelt nur Eingaben.
import { RealMatch } from '../core/reallife.js';
import { checkoutRoute } from '../core/checkout.js';
import { esc, fmt1 } from './dom.js';

export const REAL_SAVE_KEY = 'darts:realmatch';
const UNDO_DEPTH = 12;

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
    this.error = '';
    this.feed = [...feed]; // Textzeilen der letzten Aufnahmen
    this.reported = false;
    this.onClick = (e) => this.click(e);
    this.onKey = (e) => { if (e.key === 'Enter' && e.target.id === 'score') { e.preventDefault(); this.submit(); } };
    root.addEventListener('click', this.onClick);
    root.addEventListener('keydown', this.onKey);
    if (solo && !this.m) this.m = this.build(0);
    this.render();
  }

  destroy() {
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('keydown', this.onKey);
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

  submit() {
    if (!this.m || this.m.finished) return;
    const get = (id) => this.root.querySelector(id);
    const raw = get('#score')?.value.trim();
    if (raw === '' || raw === undefined) return;
    const score = Number(raw);
    const rest = this.m.remaining[0];
    const finish = score === rest;
    const darts = Number(get('#darts')?.value ?? 3);
    const doubleTries = Number(get('#dtries')?.value ?? 0);
    const err = this.m.checkVisit(score, { darts });
    if (err) { this.error = err; this.render(); return; }
    this.snapshot();
    const bust = score > rest || rest - score === 1;
    const ev = this.m.enterVisit(score, { darts, doubleTries });
    this.feed.push(`<b class="me">Du</b>: ${bust ? `${score} → Bust` : finish ? `Finish ${score} mit ${darts} ${darts === 1 ? 'Dart' : 'Darts'}` : score}${ev.legWon ? ' · <b>Leg für dich</b>' : ''}`);
    this.error = '';
    this.afterHuman();
    this.save();
    this.render();
  }

  zero() {
    const s = this.root.querySelector('#score');
    if (s) s.value = '0';
    this.submit();
  }

  save() {
    try {
      if (!this.m || this.m.finished) localStorage.removeItem(REAL_SAVE_KEY);
      else localStorage.setItem(REAL_SAVE_KEY, JSON.stringify({ match: this.m.toJSON(), meta: this.meta, feed: this.feed.slice(-30) }));
    } catch { /* Speicher voll/gesperrt */ }
  }

  click(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'first-me') this.start(0);
    else if (a === 'first-opp') this.start(1);
    else if (a === 'submit') this.submit();
    else if (a === 'bust') this.zero();
    else if (a === 'undo') this.undo();
    else if (a === 'quick') { const s = this.root.querySelector('#score'); s.value = b.dataset.v; this.submit(); }
    else if (a === 'exit') {
      if (!this.m || this.m.finished || confirm('Das Match bleibt gespeichert und lässt sich später fortsetzen. Zurück?')) this.onExit();
    } else if (a === 'done') this.onExit();
  }

  // ---- Darstellung ------------------------------------------------------------

  render() {
    if (!this.m) return this.renderStart();
    const m = this.m;
    const [sMe, sOpp] = m.statsLive;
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
            <h3>${setsLine}</h3>
            <div class="rscores" ${this.solo ? 'style="grid-template-columns:1fr"' : ''}>
              <div class="rs me ${mine ? 'active' : ''}"><span>Du${!this.solo && starter === 0 ? ' · Anwurf' : ''}</span><b>${rest}</b></div>
              ${this.solo ? '' : `<div class="rs opp ${mine ? '' : 'active'}"><span>${esc(this.oppName)}${starter === 1 ? ' · Anwurf' : ''}</span><b>${m.remaining[1]}</b></div>`}
            </div>
            ${m.finished ? this.resultBox() : `
              <p class="route">${route ? `Dein Finish: ${esc(route)}` : '&nbsp;'}</p>
              <div class="entry">
                <label>Deine Aufnahme (Punkte)
                  <input id="score" type="number" inputmode="numeric" min="0" max="180" autocomplete="off" autofocus placeholder="z. B. 60"></label>
                <label>Darts auf Doppel (auch Fehlversuche)
                  <select id="dtries"><option>0</option><option>1</option><option>2</option><option>3</option></select></label>
                <label>Darts bis Finish (nur bei Finish)
                  <select id="darts"><option>3</option><option>2</option><option>1</option></select></label>
              </div>
              <p class="muted small">Gib die Punkte der drei Darts ein. Wirfst du genau den Rest (mit Doppel), ist das Leg gewonnen. Überworfen, Rest 1 oder gar nichts getroffen: „Bust / 0“.</p>
              ${this.error ? `<p class="bad">${esc(this.error)}</p>` : ''}${this.solo ? '<p class="muted small">Ohne Gegner: Du wirfst jedes Leg in Ruhe zu Ende, so kommen sichere Doppelversuche zusammen. Gib bei Doppelversuchen jeden Dart auf ein Doppel an (auch Fehlversuche).</p>' : ''}
              <div class="actions">
                <button class="primary" data-act="submit" ${mine ? '' : 'disabled'}>Eintragen</button>
                <button data-act="bust" ${mine ? '' : 'disabled'}>Bust / 0</button>
                ${[26, 41, 45, 60, 81, 85, 100, 140, 180].map((v) => `<button class="ghost" data-act="quick" data-v="${v}">${v}</button>`).join('')}
                <button class="ghost" data-act="undo" ${this.history.length ? '' : 'disabled'}>↶ Rückgängig</button>
              </div>`}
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
    this.root.querySelector('#score')?.focus();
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
    if (this.solo) return `<div class="result up"><h3>${m.legs[0]} Legs geschafft</h3><p class="muted small">Die Testphase ist abgeschlossen: deine Startwerte stehen im Logbuch.</p><div class="actions"><button class="primary" data-act="done">Weiter</button></div></div>`;
    return `<div class="result ${won ? 'up' : 'bad'}"><h3>${won ? 'Du gewinnst' : `${esc(this.oppName)} gewinnt`}${m.format.setsToWin > 1 ? ` ${m.sets[0]}:${m.sets[1]} Sätze` : ` ${m.legs[0]}:${m.legs[1]} Legs`}</h3>
      <p class="muted small">${this.solo ? 'Die Testphase ist abgeschlossen: deine Startwerte stehen im Logbuch.' : 'Deine Würfe sind in dein Logbuch eingegangen und verändern deine Werte.'}</p>
      <div class="actions"><button class="primary" data-act="done">Weiter</button></div></div>`;
  }
}

export const formatText = (f) => (f.setsToWin > 1 ? `${f.setsToWin} Gewinnsätze zu ${f.legsToWinSet} Legs${f.twoClear ? ', Entscheidungssatz mit zwei Legs Vorsprung' : ''}` : `erster auf ${f.legsToWinSet} Legs`);
