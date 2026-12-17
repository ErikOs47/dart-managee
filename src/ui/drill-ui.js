// Bildschirm für die Trainingsspiele (Logik in core/drills.js). Der Zustand wird nach jeder Eingabe gespeichert,
// damit ein Neuladen die Übung nicht verliert.
import { esc } from './dom.js';
import {
  SCORING_VISITS, newScoring, scoringAdd, scoringUndo, scoringDone, scoringStats,
  newBobs, bobsAdd, bobsUndo, bobsDone, bobsTarget, bobsStats,
} from '../core/drills.js';

export const DRILL_SAVE_KEY = 'darts:drill';

export class DrillView {
  /** kind: 'scoring' | 'bobs27'; state: gespeicherter Zustand oder null. onFinish(state) speichert die Sitzung, onExit kehrt zurück. */
  constructor(root, { kind, state = null, onFinish, onExit }) {
    this.root = root;
    this.kind = kind;
    this.st = state ?? (kind === 'scoring' ? newScoring() : newBobs());
    this.onFinish = onFinish;
    this.onExit = onExit;
    this.error = '';
    this.onClick = (e) => this.handle(e);
    root.addEventListener('click', this.onClick);
    this.render();
  }

  save() { try { localStorage.setItem(DRILL_SAVE_KEY, JSON.stringify({ kind: this.kind, state: this.st })); } catch { /* voll */ } }
  clear() { try { localStorage.removeItem(DRILL_SAVE_KEY); } catch { /* gesperrt */ } }

  handle(e) {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const a = b.dataset.d;
    this.error = '';
    try {
      if (a === 'exit') { this.clear(); this.onExit(); return; }
      if (a === 'undo') this.st = this.kind === 'scoring' ? scoringUndo(this.st) : bobsUndo(this.st);
      else if (a === 'add') {
        const v = this.root.querySelector('#v');
        this.st = scoringAdd(this.st, Number(v.value));
      } else if (a === 'hit') this.st = bobsAdd(this.st, Number(b.dataset.h));
      else if (a === 'finish') { this.onFinish(this.st); this.clear(); return; }
      this.save();
    } catch (err) { this.error = err.message; }
    this.render();
  }

  render() {
    const st = this.st;
    let body;
    if (this.kind === 'scoring') {
      const s = scoringStats(st);
      const done = scoringDone(st);
      body = `<h2>Scoring-Runde</h2>
        <p class="muted small">Wirf je drei Darts frei auf Scoring (zum Beispiel T20) und tippe die Summe jeder Aufnahme ein. ${SCORING_VISITS} Aufnahmen.</p>
        <div class="big">Aufnahme ${Math.min(st.visits.length + 1, SCORING_VISITS)} / ${SCORING_VISITS}</div>
        <div>Ø ${s.darts ? s.avg.toFixed(1).replace('.', ',') : '–'} · beste ${s.best} · 180er ${s.c180}</div>
        ${done ? '' : '<input id="v" type="number" min="0" max="180" inputmode="numeric" placeholder="Punkte der Aufnahme" autofocus><button class="primary" data-d="add">Eintragen</button>'}
        <div class="muted small">${st.visits.join(' · ') || 'noch keine Aufnahme'}</div>`;
    } else {
      const s = bobsStats(st);
      const done = bobsDone(st);
      body = `<h2>Bob's 27</h2>
        <p class="muted small">Start 27 Punkte. Wirf je drei Darts auf D1, D2 … D20. Treffer addieren das doppelte der Zahl je Treffer, drei Fehlwürfe ziehen es ab. Bei 0 oder weniger ist Schluss.</p>
        <div class="big">${done ? 'Fertig' : `Ziel: D${bobsTarget(st)}`}</div>
        <div>Punkte <b>${st.score}</b> · Treffer ${s.hits} von ${s.tries} Darts (${s.tries ? Math.round(s.quote * 100) : 0} %)</div>
        ${done ? '' : '<div class="hitbtns">' + [0, 1, 2, 3].map((h) => `<button data-d="hit" data-h="${h}">${h}</button>`).join('') + '</div><div class="muted small">Wie viele der drei Darts haben das Doppel getroffen?</div>'}
        <div class="muted small">${st.hits.map((h, i) => `D${i + 1}:${h}`).join(' · ')}</div>`;
    }
    const n = this.kind === 'scoring' ? st.visits.length : st.hits.length;
    this.root.innerHTML = `<main class="drill">${body}
      ${this.error ? `<p class="bad small">${esc(this.error)}</p>` : ''}
      <div class="actions">
        <button data-d="undo" ${n ? '' : 'disabled'}>Letzte zurück</button>
        <button class="primary" data-d="finish" ${n ? '' : 'disabled'}>${(this.kind === 'scoring' ? scoringDone(st) : bobsDone(st)) ? 'Speichern' : 'Beenden und speichern'}</button>
        <button class="ghost" data-d="exit">Abbrechen</button>
      </div></main>`;
  }

  destroy() { this.root.removeEventListener('click', this.onClick); this.root.innerHTML = ''; }
}
