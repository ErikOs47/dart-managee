// Spieler- und Trainingsansicht (Phase 2). Zeigt nur an; alle Regeln liegen in core/player.js.
import {
  ATTRS, ATTR_LABELS, ACTIVITIES, ACTIVITY_LABELS, SLOTS_PER_WEEK, advanceWeek, playWeek, trainingBreakdown,
  injuryChance, energyOf, overall, decayPerWeek, defaultPlan,
} from '../core/player.js';
import { createRng } from '../core/rng.js';
import { TRAINING } from '../core/player.js';
import { knownShare } from '../core/checkout.js';
import { esc, fmt1 } from './dom.js';

export const CAREER_KEY = 'darts:career';

const stars = (v) => '★'.repeat(Math.round(v / 20)) + '☆'.repeat(5 - Math.round(v / 20));
const signed = (n, d = 2) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(d).replace('.', ',')}`;

export class TrainingView {
  constructor(root, career, { onSave, onExit, onPlay, opponents }) {
    this.root = root;
    this.c = career;
    this.onSave = onSave;
    this.onExit = onExit;
    this.onPlay = onPlay;
    this.opponents = opponents;
    this.last = null; // Bericht der zuletzt gespielten Woche
    this.onClick = (e) => this.handleClick(e);
    this.root.addEventListener('click', this.onClick); // einmalig (Delegation), render() ersetzt nur den Inhalt
    this.render();
  }

  get p() { return this.c.player; }

  // Vorschau: dieselbe Rechnung wie die echte Woche (Training ist deterministisch, nur die Verletzung würfelt).
  preview() {
    return advanceWeek(this.p, this.c.plan, createRng(1)).report;
  }

  render() {
    const p = this.p;
    const prev = this.preview();
    const injured = p.injuredWeeks > 0;
    const ageY = Math.floor(p.age);
    const potLo = Math.round((p.potential - 3) / 5) * 5;
    const knowledge = Math.round(knownShare(p.ratings.checkout) * 100);
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>${esc(p.name)}</h1><span class="muted">${ageY} Jahre · Woche ${this.c.week} · Ø ${fmt1(overall(p.ratings))}</span></div>
          <div class="actions"><button data-act="menu">Zum Menü</button></div>
        </header>
        <div class="cgrid">
          <section class="panel">
            <h3>Attribute</h3>
            ${ATTRS.map((a) => this.attrRow(a, prev)).join('')}
            <p class="muted small">Potenzial (geschätzt): ${potLo}–${potLo + 10} · Talent ${stars(p.talent)}</p>
            <p class="muted small">Checkout ${Math.round(p.ratings.checkout)}: Du kennst ${knowledge} % der möglichen Finishs.</p>
          </section>
          <section class="panel">
            <h3>Verfassung</h3>
            <div class="vmeter"><span>Frische</span><div class="mbar"><i style="width:${energyOf(p)}%"></i></div><b>${Math.round(energyOf(p))}</b></div>
            <div class="vmeter"><span>Erfahrung</span><div class="mbar gold"><i style="width:${p.experience}%"></i></div><b>${Math.round(p.experience)}</b></div>
            ${injured ? `<p class="bad">Verletzt: noch ${p.injuredWeeks} ${p.injuredWeeks === 1 ? 'Woche' : 'Wochen'}. Training fällt aus.</p>` : ''}
            <p class="muted small">Frische geht direkt ins Match ein: weniger Frische = mehr Müdigkeit, besonders bei langen Matches und geringer Ausdauer.</p>
            ${this.last ? this.reportBox(this.last) : ''}
          </section>
          <section class="panel wide">
            <h3>Trainingsplan (${SLOTS_PER_WEEK} Einheiten pro Woche)</h3>
            <div class="slots">
              ${this.c.plan.map((act, i) => `<label>${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][i]}
                <select data-slot="${i}" ${injured ? 'disabled' : ''}>${ACTIVITIES.map((a) => `<option value="${a}"${a === act ? ' selected' : ''}>${ACTIVITY_LABELS[a]}</option>`).join('')}</select></label>`).join('')}
            </div>
            <p class="small">${injured ? 'Du bist verletzt: alle Einheiten werden zu Ruhe.' : `Vorschau: Frische nach der Woche <b>${Math.round(100 - prev.fatigueAfter)}</b> (${signed(prev.fatigueBefore - prev.fatigueAfter, 0)}) · Verletzungsrisiko <b class="${injuryChance(prev.fatigueAfter, p.age) > 0 ? 'bad' : ''}">${(injuryChance(prev.fatigueAfter, p.age) * 100).toFixed(1).replace('.', ',')} %</b>`}</p>
            <p class="muted small">Faustregel: 5 Einheiten + 2 Ruhetage halten die Frische. Ein Match pro Woche kostet zusätzlich etwa 5–15 Frische.</p>
            <div class="actions">
              <button class="primary" data-act="week">Woche spielen</button>
              <button data-act="weeks4">4 Wochen</button>
              <button data-act="year">1 Jahr (stoppt bei Überlastung)</button>
              <button class="ghost" data-act="preset-balanced">Standardplan</button>
              <button class="ghost" data-act="preset-rest">Alles Ruhe</button>
            </div>
          </section>
          <section class="panel wide">
            <h3>Match bestreiten</h3>
            <div class="slots">
              <label>Gegner<select id="opp">${this.opponents.map((o) => `<option value="${o.id}">${esc(o.name)} · ${esc(o.tier)}</option>`).join('')}</select></label>
              <label>Format<select id="fmt"><option value="legs3">Erster auf 3 Legs</option><option value="legs5" selected>Erster auf 5 Legs</option><option value="sets2">2 Gewinnsätze</option></select></label>
              <div class="actions" style="align-self:end"><button class="primary" data-act="play" ${injured ? 'disabled' : ''}>Match starten</button></div>
            </div>
            ${injured ? '<p class="bad small">Verletzt: kein Match möglich.</p>' : ''}
          </section>
        </div>
      </main>`;
    this.bind();
  }

  attrRow(a, prev) {
    const p = this.p;
    const v = p.ratings[a];
    const b = trainingBreakdown(p, a);
    const pg = prev.gains[a] - prev.decay[a];
    const tip = `Ertrag pro Einheit ${signed(b.gain, 3)} = Basis ${b.base.toFixed(2)} · Talent ${b.talent.toFixed(2)} · Alter ${b.age.toFixed(2)} · Stufe ${b.level.toFixed(2)} · Potenzial-Luft ${b.headroom.toFixed(2)} · Frische ${b.fatigue.toFixed(2)} · Erfahrung ${b.experience.toFixed(2)}${decayPerWeek(a, p.age) > 0 ? ` · Abbau ${(decayPerWeek(a, p.age) * 52).toFixed(2)}/Jahr` : ''}`;
    return `<div class="arow" title="${esc(tip)}"><span>${ATTR_LABELS[a]}</span><div class="mbar"><i style="width:${v}%"></i><u style="left:${p.potential}%"></u></div><b>${Math.round(v)}</b><em class="${pg < -0.001 ? 'bad' : pg > 0.001 ? 'up' : 'muted'}">${Math.abs(pg) < 0.005 ? '·' : signed(pg)}</em></div>`;
  }

  reportBox(r) {
    const parts = ATTRS.filter((a) => r.gains[a] - r.decay[a] !== 0).map((a) => `${ATTR_LABELS[a]} ${signed(r.gains[a] - r.decay[a])}`);
    return `<div class="rep"><b>Letzte Woche:</b> ${parts.length ? parts.join(' · ') : 'keine Veränderung'}${r.newInjury ? `<br><span class="bad">Verletzung! ${r.injuredWeeks} Wochen Pause.</span>` : ''}${r.forcedRest ? '<br>Verletzungspause.' : ''}</div>`;
  }

  bind() {
    this.root.querySelectorAll('[data-slot]').forEach((el) => el.addEventListener('change', () => {
      this.c = { ...this.c, plan: this.c.plan.map((a, i) => (i === Number(el.dataset.slot) ? el.value : a)) };
      this.persist();
      this.render();
    }));
  }

  handleClick(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'menu') this.onExit();
    else if (act === 'week') this.advance(1);
    else if (act === 'weeks4') this.advance(4);
    else if (act === 'year') this.advance(52, true);
    else if (act === 'preset-balanced') this.setPlan(defaultPlan());
    else if (act === 'preset-rest') this.setPlan(Array(SLOTS_PER_WEEK).fill('rest'));
    else if (act === 'play') this.onPlay(this.root.querySelector('#opp').value, this.root.querySelector('#fmt').value, this.c);
  }

  setPlan(plan) { this.c = { ...this.c, plan }; this.persist(); this.render(); }

  // Zeitraffer hält an, sobald die Erschöpfung in den Verletzungsbereich kommt oder eine Verletzung eintritt.
  advance(n, careful = false) {
    for (let i = 0; i < n; i++) {
      const r = playWeek(this.c);
      this.c = r.career;
      this.last = r.report;
      if (careful && (r.report.newInjury || r.report.fatigueAfter >= TRAINING.injuryFatigue)) break;
    }
    this.persist();
    this.render();
  }

  persist() { this.onSave(this.c); }
  destroy() { this.root.removeEventListener('click', this.onClick); this.root.innerHTML = ''; }
}
