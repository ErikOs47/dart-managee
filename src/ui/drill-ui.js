// Bildschirm für die Trainingsspiele (Logik in core/drills.js). Der Zustand wird nach jeder Eingabe gespeichert,
// damit ein Neuladen die Übung nicht verliert. Eingabe nur über Tasten, nie über die Bildschirmtastatur.
import { ask, buzz, esc, info } from './dom.js';
import { specFor, drillAdd, drillUndo, drillDone, drillPrompt, drillSummary, drillInput } from '../core/drills.js';
import { keepAwake } from './wakelock.js';

export const DRILL_SAVE_KEY = 'darts:drill';

export class DrillView {
  /** state: Zustand aus startDrill(); onFinish(state) speichert die Sitzung, onExit kehrt zurück. */
  constructor(root, { state, onFinish, onExit }) {
    this.root = root;
    this.st = state;
    this.onFinish = onFinish;
    this.onExit = onExit;
    this.error = '';
    this.resetEntry();
    this.onClick = (e) => this.handle(e);
    this.onKey = (e) => this.key(e);
    root.addEventListener('click', this.onClick);
    window.addEventListener('keydown', this.onKey);
    keepAwake(true);
    this.render();
  }

  resetEntry() { this.tot = ''; this.fd = null; this.fdt = 0; this.sh = { s: 0, d: 0, t: 0 }; }
  save() { try { localStorage.setItem(DRILL_SAVE_KEY, JSON.stringify(this.st)); } catch { /* voll */ } }
  clear() { try { localStorage.removeItem(DRILL_SAVE_KEY); } catch { /* gesperrt */ } }

  add(value) {
    try {
      this.st = drillAdd(this.st, value);
      this.error = '';
      this.resetEntry();
      this.save();
    } catch (err) { this.error = err.message; }
    this.render();
  }

  pad(k) {
    const { max } = specFor(this.st).range(this.st.entries);
    if (k === 'back') this.tot = this.tot.slice(0, -1);
    else {
      const next = this.tot === '0' ? k : this.tot + k;
      this.tot = Number(next) > max ? k : next;
    }
    this.error = '';
    this.render();
  }

  // Tastatur am Rechner: Ziffern, Rücktaste, Eingabetaste
  key(e) {
    if (document.querySelector('.infopop') || drillDone(this.st) || drillInput(this.st) !== 'number') return;
    if (/^\d$/.test(e.key)) this.pad(e.key);
    else if (e.key === 'Backspace') this.pad('back');
    else if (e.key === 'Enter' && this.tot !== '') { e.preventDefault(); this.add(Number(this.tot)); }
  }

  async discard() {
    if (this.st.entries.length && await ask('Übung verwerfen?', 'Die Eingaben dieser Übung gehen verloren.', { ok: 'Verwerfen', danger: true }) !== 'ok') return;
    this.clear();
    this.onExit();
  }

  handle(e) {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    const a = b.dataset.d;
    if (a === 'pause') this.onExit();
    else if (a === 'exit') this.discard();
    else if (a === 'finish') { this.clear(); this.onFinish(this.st); } // erst löschen: nie doppelt buchen
    else if (a === 'undo') { this.st = drillUndo(this.st); this.error = ''; this.resetEntry(); this.save(); this.render(); }
    else if (a === 'opt') { buzz(12); this.add(Number(b.dataset.v)); }
    else if (a === 'pad') this.pad(b.dataset.k);
    else if (a === 'num') this.add(Number(this.tot));
    else if (a === 'fd') { this.fd = Number(b.dataset.v); this.fdt = this.fd > 0 ? Math.min(Math.max(1, this.fdt), this.fd) : 0; this.error = ''; this.render(); }
    else if (a === 'fdt') { this.fdt = Number(b.dataset.v); this.render(); }
    else if (a === 'fin') this.add({ d: this.fd, dt: this.fdt });
    else if (a === 'shn') { this.sh = { ...this.sh, [b.dataset.k]: Number(b.dataset.v) }; this.render(); }
    else if (a === 'sh') this.add({ ...this.sh });
  }

  inputHtml() {
    const st = this.st;
    const sp = specFor(st);
    const kind = drillInput(st);
    const go = (act, ok) => `<button class="primary big" data-d="${act}" ${ok ? '' : 'disabled'}>Weiter ✓</button>`;
    if (kind === 'number') {
      const r = sp.range(st.entries);
      const keys = (r.max < 10 ? Array.from({ length: r.max + 1 }, (_, i) => String(i)) : ['7', '8', '9', '4', '5', '6', '1', '2', '3']).map((k) => `<button data-d="pad" data-k="${k}">${k}</button>`).join('');
      const zero = r.max < 10 ? '' : '<button data-d="pad" data-k="0">0</button><span></span>';
      return `<div class="tdisp"><small>${r.min} bis ${r.max}</small><b>${this.tot === '' ? '–' : this.tot}</b></div>
        <div class="keypad ${r.max < 10 ? 'few' : ''}">${keys}<button class="ghost" data-d="pad" data-k="back" aria-label="Löschen">⌫</button>${zero}</div>${go('num', this.tot !== '')}`;
    }
    if (kind === 'buttons') {
      const o = sp.options(st.entries, st.params);
      return `<div class="hitbtns" style="grid-template-columns:repeat(${o.length},1fr)">${o.map((x) => `<button class="${o.length === 2 ? (x.v ? 'hit' : 'nohit') : ''}" data-d="opt" data-v="${x.v}">${esc(x.label)}</button>`).join('')}</div>`;
    }
    if (kind === 'finish') {
      const n = sp.maxDarts;
      const maxT = this.fd > 0 ? this.fd : n;
      const key = (act, v, label, on, dis = false) => `<button class="${on ? 'primary' : ''}" data-d="${act}" data-v="${v}" aria-pressed="${on}" ${dis ? 'disabled' : ''}>${label}</button>`;
      return `<span class="eyebrow">Geschafft mit</span><div class="numgrid">${key('fd', 0, '✗ Nein', this.fd === 0)}${Array.from({ length: n }, (_, i) => key('fd', i + 1, i + 1, this.fd === i + 1)).join('')}</div>
        <span class="eyebrow">Darts auf Doppel ${info('Alle Darts, die auf ein Doppel gingen, auch Fehlversuche und der Abschlussdart.', 'Darts auf Doppel')}</span>
        <div class="numgrid">${Array.from({ length: n + 1 }, (_, i) => key('fdt', i, i, this.fd !== null && this.fdt === i, this.fd === null || i > maxT || (this.fd > 0 && i === 0))).join('')}</div>${go('fin', this.fd !== null)}`;
    }
    const left = 3 - this.sh.s - this.sh.d - this.sh.t;
    return `<div class="shang">${[['s', 'Single'], ['d', 'Double'], ['t', 'Triple']].map(([k, l]) => `<span>${l}</span>${[0, 1, 2, 3].map((v) => `<button class="${this.sh[k] === v ? 'primary' : ''}" data-d="shn" data-k="${k}" data-v="${v}" aria-pressed="${this.sh[k] === v}" ${v > this.sh[k] + left ? 'disabled' : ''}>${v}</button>`).join('')}`).join('')}</div>${go('sh', true)}`;
  }

  render() {
    const st = this.st;
    const sp = specFor(st);
    const done = drillDone(st);
    const p = drillPrompt(st);
    const s = drillSummary(st);
    const n = st.entries.length;
    const steps = ['atc', 'rtw'].includes(st.id) ? st.entries.reduce((a, b) => a + b, 0) : n;
    const part = done ? 100 : Math.min(100, Math.round((steps / sp.total(st.params)) * 100));
    this.root.innerHTML = `<main class="drill">
      <header class="chead"><div><h1>${esc(sp.name)} ${info(sp.desc, sp.name)}</h1></div><div class="actions"><button data-d="pause">${n && !done ? 'Pausieren' : 'Zurück'}</button></div></header>
      <div class="goal"><b class="big">${done ? 'Fertig' : esc(p.title)}</b>${done ? '' : `<span>${esc(p.hint)}</span>`}<div class="track"><i style="width:${part}%"></i></div></div>
      <div class="dres"><b>${esc(s.main)}</b><span>${esc(s.sub)}</span></div>
      ${done ? '' : this.inputHtml()}
      ${this.error ? `<p class="bad small">${esc(this.error)}</p>` : ''}
      <div class="actions dacts">
        <button data-d="undo" ${n ? '' : 'disabled'}>↶ Rückgängig</button>
        <button class="${done ? 'primary' : ''}" data-d="finish" ${n ? '' : 'disabled'}>${done ? 'Speichern' : 'Beenden und speichern'}</button>
        ${n ? '<button class="ghost" data-d="exit">Verwerfen</button>' : ''}
      </div>
      ${s.log ? `<div class="muted small dlog">${esc(s.log)}</div>` : ''}</main>`;
    this.root.classList.add('still'); // Auftritt nur beim ersten Bild
  }

  destroy() {
    keepAwake(false);
    window.removeEventListener('keydown', this.onKey);
    this.root.removeEventListener('click', this.onClick);
    this.root.classList.remove('still');
    this.root.innerHTML = '';
  }
}
