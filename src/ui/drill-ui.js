// Bildschirm für die Trainingsspiele (Logik in core/drills.js). Der Zustand wird nach jeder Eingabe gespeichert,
// damit ein Neuladen die Übung nicht verliert.
import { esc } from './dom.js';
import { specFor, drillAdd, drillUndo, drillDone, drillPrompt, drillSummary, drillInput } from '../core/drills.js';

export const DRILL_SAVE_KEY = 'darts:drill';

export class DrillView {
  /** state: Zustand aus startDrill(); onFinish(state) speichert die Sitzung, onExit kehrt zurück. */
  constructor(root, { state, onFinish, onExit }) {
    this.root = root;
    this.st = state;
    this.onFinish = onFinish;
    this.onExit = onExit;
    this.error = '';
    this.onClick = (e) => this.handle(e);
    root.addEventListener('click', this.onClick);
    this.render();
  }

  save() { try { localStorage.setItem(DRILL_SAVE_KEY, JSON.stringify(this.st)); } catch { /* voll */ } }
  clear() { try { localStorage.removeItem(DRILL_SAVE_KEY); } catch { /* gesperrt */ } }
  val(sel) { return this.root.querySelector(sel); }

  handle(e) {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const a = b.dataset.d;
    this.error = '';
    try {
      if (a === 'exit') { this.clear(); this.onExit(); return; }
      if (a === 'finish') { this.onFinish(this.st); this.clear(); return; }
      if (a === 'undo') this.st = drillUndo(this.st);
      else if (a === 'opt') this.st = drillAdd(this.st, Number(b.dataset.v));
      else if (a === 'num') this.st = drillAdd(this.st, Number(this.val('#v').value));
      else if (a === 'fin') this.st = drillAdd(this.st, { d: Number(this.val('#fd').value), dt: Number(this.val('#fdt').value) });
      else if (a === 'sh') this.st = drillAdd(this.st, { s: Number(this.val('#ss').value), d: Number(this.val('#sd').value), t: Number(this.val('#st').value) });
      this.save();
    } catch (err) { this.error = err.message; }
    this.render();
  }

  inputHtml() {
    const st = this.st;
    const sp = specFor(st);
    const kind = drillInput(st);
    const opts = (max, lab = (i) => i) => Array.from({ length: max + 1 }, (_, i) => `<option value="${i}">${lab(i)}</option>`).join('');
    if (kind === 'number') {
      const r = sp.range(st.entries);
      return `<input id="v" type="number" min="${r.min}" max="${r.max}" inputmode="numeric" placeholder="${r.min} bis ${r.max}" autofocus><button class="primary" data-d="num">Eintragen</button>`;
    }
    if (kind === 'buttons') {
      const o = sp.options(st.entries, st.params);
      return `<div class="hitbtns" style="grid-template-columns:repeat(${o.length},1fr)">${o.map((x) => `<button data-d="opt" data-v="${x.v}">${esc(x.label)}</button>`).join('')}</div>`;
    }
    if (kind === 'finish') {
      return `<label class="small">Ergebnis<select id="fd"><option value="0">Nicht geschafft</option>${Array.from({ length: sp.maxDarts }, (_, i) => `<option value="${i + 1}">Geschafft mit ${i + 1} Dart${i ? 's' : ''}</option>`).join('')}</select></label>
        <label class="small">Darts auf ein Doppel (inkl. Abschlussdart)<select id="fdt">${opts(sp.maxDarts)}</select></label>
        <button class="primary" data-d="fin">Eintragen</button>`;
    }
    return `<div class="slots"><label>Singles<select id="ss">${opts(3)}</select></label><label>Doubles<select id="sd">${opts(3)}</select></label><label>Triples<select id="st">${opts(3)}</select></label></div><button class="primary" data-d="sh">Eintragen</button>`;
  }

  render() {
    const st = this.st;
    const sp = specFor(st);
    const done = drillDone(st);
    const p = drillPrompt(st);
    const s = drillSummary(st);
    const n = st.entries.length;
    this.root.innerHTML = `<main class="drill">
      <h2>${esc(sp.name)}</h2>
      <p class="muted small">${esc(sp.desc)}</p>
      <div class="big">${done ? 'Fertig' : esc(p.title)}</div>
      ${done ? '' : `<p class="small">${esc(p.hint)}</p>`}
      <div><b>${esc(s.main)}</b> · ${esc(s.sub)}</div>
      ${done ? '' : this.inputHtml()}
      ${s.log ? `<div class="muted small">${esc(s.log)}</div>` : ''}
      ${this.error ? `<p class="bad small">${esc(this.error)}</p>` : ''}
      <div class="actions">
        <button data-d="undo" ${n ? '' : 'disabled'}>Letzte zurück</button>
        <button class="primary" data-d="finish" ${n ? '' : 'disabled'}>${done ? 'Speichern' : 'Beenden und speichern'}</button>
        <button class="ghost" data-d="exit">Abbrechen</button>
      </div></main>`;
  }

  destroy() { this.root.removeEventListener('click', this.onClick); this.root.innerHTML = ''; }
}
