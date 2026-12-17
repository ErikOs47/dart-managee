// Spieler- und Trainingsansicht (Phase 2). Zeigt nur an; alle Regeln liegen in core/player.js.
import {
  ATTRS, ATTR_LABELS, ACTIVITIES, ACTIVITY_LABELS, SLOTS_PER_WEEK, advanceWeek, playWeek, trainingBreakdown,
  injuryChance, energyOf, overall, decayPerWeek, recommendedPlan, agingOf, traitsOf, capOf,
} from '../core/player.js';
import { createRng } from '../core/rng.js';
import { TRAINING } from '../core/player.js';
import { knownShare } from '../core/checkout.js';
import { rankTable, strengthRank, TOUR_CARDS } from '../core/ranking.js';
import { humanCalendar, pendingOf, HUMAN_ID } from '../core/world.js';
import { TIER_NAMES, RANK_CARDS, describeFormat } from '../core/calendar.js';
import {
  finOf, canAfford, eventCost, effectivePlan, trainingOpts, weeklyCost, acceptOffer, declineOffer, setJob, setStaff, buyGear, staffActive,
  STAFF, LIVING, JOB_PAY, JOB_REST_SLOTS, MAX_SPONSORS,
} from '../core/economy.js';
import {
  gearOf, gearPrefs, gearFeel, gearOffsets, describePart, partPrice, BARREL_WEIGHTS, FLIGHTS, SHAFTS, TIER_NAMES as GEAR_TIERS, FLIGHT_LABELS, SHAFT_LABELS,
} from '../core/gear.js';
import { COUNTRIES } from '../core/names.js';
import { estimate, practiceSession, recordSession, advanceRealWeek, needsTest, TEST_LEGS } from '../core/reallife.js';
import { recordsOf, headToHead, recent, titlesOf, trendOf } from '../core/history.js';
import { lineChart } from './chart.js';
import { esc, fmt1 } from './dom.js';

export const CAREER_KEY = 'darts:career';

const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} €`;
const stars = (v) => '★'.repeat(Math.round(v / 20)) + '☆'.repeat(5 - Math.round(v / 20));
const signed = (n, d = 2) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(d).replace('.', ',')}`;

export class TrainingView {
  constructor(root, career, { onTest, onSave, onExit, onPlay, opponents, world, onStep, onEnter, onPlayWorld, onSimWorld }) {
    this.root = root;
    this.c = career;
    this.world = world;     // Welt (Phase 3) oder null
    this.onStep = onStep;   // (Karriere) → { world, pending }: eine Weltwoche; hält an, wenn ein Spiel des Menschen ansteht
    this.onEnter = onEnter; // (Woche, Turnier-ID | null) → neue Welt: Anmeldung
    this.onPlayWorld = onPlayWorld; // (Karriere) → startet das offene Turnierspiel im Matchbildschirm
    this.onSimWorld = onSimWorld;   // (Karriere) → { career, world }: offenes Spiel simulieren
    this.tab = 'training';
    this.rows = 40;
    this.onTest = onTest;   // Real-Life: startet die Testphase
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
    const fin = finOf(this.c);
    return advanceWeek(this.p, effectivePlan(fin, this.c.plan), createRng(1), { noise: false, ...trainingOpts(fin) }).report;
  }

  render() {
    if (this.tab === 'welt' && this.world) return this.renderWorld();
    if (this.tab === 'kalender' && this.world) return this.renderCalendar();
    if (this.tab === 'finanzen') return this.renderFinance();
    if (this.tab === 'historie') return this.renderHistory();
    if (this.tab === 'ausruestung' && !this.c.real) return this.renderGear();
    if (this.tab === 'training' && this.c.real) return this.renderReal();
    const p = this.p;
    const prev = this.preview();
    const injured = p.injuredWeeks > 0;
    const blocked = !!this.pending();
    const ageY = Math.floor(p.age);
    const potLo = Math.round((p.potential - 3) / 5) * 5;
    const knowledge = Math.round(knownShare(p.ratings.checkout) * 100);
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>${esc(p.name)}</h1><span class="muted">${ageY} Jahre · Woche ${this.c.week} · Ø ${fmt1(overall(p.ratings))}</span></div>
          <div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div>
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
            <p class="small">Form: <b>${this.formWord()}</b> <span class="muted">(${signed(p.formTrend ?? 0, 1)} Fähigkeitspunkte im Match, wechselt über Wochen)</span></p>
            <div class="vmeter"><span>Erfahrung</span><div class="mbar gold"><i style="width:${p.experience}%"></i></div><b>${Math.round(p.experience)}</b></div>
            ${injured ? `<p class="bad">Verletzt: noch ${p.injuredWeeks} ${p.injuredWeeks === 1 ? 'Woche' : 'Wochen'}. Training fällt aus.</p>` : ''}
            <p class="muted small">Veranlagung: ${this.traitsLabel()}. ▲/▼ an Attributen zeigt starke/schwache Lernanlage; der graue Strich ist deine persönliche Obergrenze.</p>
            <p class="muted small">Alterungsprofil: ${this.agingLabel()}. Leistungsabfall beginnt individuell, Mental und Checkout halten länger.</p>
            <p class="muted small">Frische geht direkt ins Match ein: weniger Frische = mehr Müdigkeit, besonders bei langen Matches und geringer Ausdauer.</p>
            ${this.last ? this.reportBox(this.last) : ''}
          </section>
          ${this.pendingPanel()}
          <section class="panel wide">
            <h3>Trainingsplan (${SLOTS_PER_WEEK} Einheiten pro Woche)</h3>
            <div class="slots">
              ${this.c.plan.map((act, i) => `<label>${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][i]}
                <select data-slot="${i}" ${injured ? 'disabled' : ''}>${ACTIVITIES.map((a) => `<option value="${a}"${a === act ? ' selected' : ''}>${ACTIVITY_LABELS[a]}</option>`).join('')}</select></label>`).join('')}
            </div>
            <p class="small">${injured ? 'Du bist verletzt: alle Einheiten werden zu Ruhe.' : `Vorschau: Frische nach der Woche <b>${Math.round(100 - prev.fatigueAfter)}</b> (${signed(prev.fatigueBefore - prev.fatigueAfter, 0)}) · Verletzungsrisiko <b class="${injuryChance(prev.fatigueAfter, p.age, traitsOf(p).fragility) > 0 ? 'bad' : ''}">${(injuryChance(prev.fatigueAfter, p.age, traitsOf(p).fragility) * 100).toFixed(1).replace('.', ',')} %</b>`}</p>
            <p class="muted small">Faustregel: 5 Einheiten + 2 Ruhetage halten die Frische bei durchschnittlicher Erholung (deine: ${this.recoveryWord()}). Ein Match pro Woche kostet zusätzlich etwa 5–15 Frische. „Empfohlener Plan“ passt zu deiner Erholung.</p>
            <div class="actions">
              <button class="primary" data-act="week" ${blocked ? 'disabled' : ''}>Woche spielen</button>
              <button data-act="weeks4" ${blocked ? 'disabled' : ''}>4 Wochen</button>
              <button data-act="year" ${blocked ? 'disabled' : ''}>1 Jahr (stoppt bei Überlastung oder Turnierspiel)</button>
              <button class="ghost" data-act="preset-balanced">Empfohlener Plan</button>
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

  saveLog() {
    const v = (id) => this.root.querySelector(id)?.value;
    try {
      const s = practiceSession(this.c.week, { darts: v('#l-darts'), points: v('#l-points'), tries: v('#l-tries'), hits: v('#l-hits'), c180: v('#l-180') });
      this.c = recordSession(this.c, s);
      this.notice = null;
      this.persist();
    } catch (err) { this.notice = err.message; }
    this.render();
  }

  renderReal() {
    const p = this.p;
    const real = this.c.real;
    const e = estimate(real, this.c.week);
    const injuredNote = '';
    const blocked = !!this.pending() || needsTest(real);
    const tested = e.known;
    const rows = [['scoring', 'Scoring'], ['doubles', 'Doppel']].map(([a, l]) => `<div class="arow"><span>${l}</span><div class="mbar"><i style="width:${tested ? p.ratings[a] : 0}%"></i></div><b>${tested ? Math.round(p.ratings[a]) : '–'}</b><em class="muted">${!tested ? '' : a === 'scoring' ? `Ø ${fmt1(e.avg)}` : `${Math.round(e.dbl * 100)} %`}</em></div>`).join('');
    const test = needsTest(real);
    const hist = [...real.sessions].reverse().slice(0, 8).map((s) => `<li><span class="muted">W${s.week}</span> ${s.kind === 'match' ? (s.friendly ? 'Freundschaftsspiel' : 'Match') : s.kind === 'test' ? 'Testphase' : 'Training'}: ${s.darts} Darts, Ø ${fmt1((s.points / s.darts) * 3)}${s.tries ? `, Doppel ${s.hits}/${s.tries}` : ''}${s.c180 ? `, ${s.c180}× 180` : ''}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>${esc(p.name)}</h1><span class="muted">Real-Life · ${Math.floor(p.age)} Jahre · Woche ${this.c.week}</span></div>
          <div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div>
        </header>
        <div class="cgrid">
          ${test ? `<section class="panel wide pending">
            <h3>Testphase: ${TEST_LEGS} Legs ohne Gegner</h3>
            <p>Bevor die Karriere startet, ermittelt die App deinen Average und deine Doppelquote. Du wirfst ${TEST_LEGS} Legs 501 allein am Board und tippst jede Aufnahme ein. Ohne Gegner kommst du in jedem Leg bis zum Finish, so entstehen genug Doppelversuche. Wirf ruhig, wie du im Match werfen würdest. Das Spiel läuft erst danach weiter.</p>
            <div class="actions"><button class="primary" data-act="test">Testphase starten</button></div>
          </section>` : ''}
          <section class="panel">
            <h3>Deine Werte (aus echten Würfen)</h3>
            ${rows}
            <p class="muted small">Scoring ← Average, Doppel ← Doppelquote, geschätzt aus deinen echten Würfen (Datenbasis: ${e.rawDarts} Darts, ${e.rawTries} Doppelversuche aus ${e.sessions} ${e.sessions === 1 ? 'Sitzung' : 'Sitzungen'}). Neuere Würfe zählen mehr: Daten, die ein halbes Jahr alt sind, zählen nur noch halb. ${real.prior ? `Dazu kommt deine Anfangs-Selbsteinschätzung (Ø ${fmt1(real.prior.avg)}, Doppel ${Math.round(real.prior.dbl * 100)} %) mit geringem Gewicht.` : ''}${e.rawTries && e.rawTries < 60 ? ` Mit nur ${e.rawTries} Doppelversuchen ist die Doppelquote noch ungenau (grob ±5 Prozentpunkte); sie schärft sich mit jedem Match und Training.` : ''}</p>
          </section>
          <section class="panel">
            <h3>Training protokollieren</h3>
            <div class="logform">
              <label>Darts geworfen<input id="l-darts" type="number" min="3" inputmode="numeric" placeholder="z. B. 300"></label>
              <label>Punkte gesamt<input id="l-points" type="number" min="0" inputmode="numeric" placeholder="z. B. 5100"></label>
              <label>Doppelversuche<input id="l-tries" type="number" min="0" inputmode="numeric" placeholder="optional"></label>
              <label>Doppeltreffer<input id="l-hits" type="number" min="0" inputmode="numeric" placeholder="optional"></label>
              <label>180er<input id="l-180" type="number" min="0" inputmode="numeric" placeholder="optional"></label>
            </div>
            ${this.notice ? `<p class="bad small">${esc(this.notice)}</p>` : ''}
            <p class="muted small">Zum Beispiel aus einer Trainings-App oder einem Zettel. Punkte gesamt = alle Punkte, die du in diesen Darts erzielt hast (Average = Punkte ÷ Darts × 3). Für die Doppelquote zählen nur Darts, die auf ein Doppel gingen.</p>
            <div class="actions"><button class="primary" data-act="log-save">Einheit speichern</button></div>
            <ul class="log">${hist || '<li class="muted">Noch keine Sitzung. Matches gegen die Welt zählen automatisch mit.</li>'}</ul>
            ${injuredNote}
          </section>
          ${this.pendingPanel()}
          <section class="panel wide">
            <h3>Zeit</h3>
            <p class="small">Eine Woche ist so lang, wie du willst: Du spielst echte Turnierspiele und Übungseinheiten und gehst dann zur nächsten Woche. Preisgeld und Kosten laufen wie im normalen Spiel.</p>
            <label class="small"><input type="checkbox" data-act="short" ${real.short ? 'checked' : ''}> Kurzformat: Legs und Sätze halbiert, damit ein Turnierabend machbar bleibt (Gegner gegeneinander spielen weiter das volle Format).</label>
            <div class="actions">
              <button class="primary" data-act="week" ${blocked ? 'disabled' : ''}>Woche abschließen</button>
              <button data-act="weeks4" ${blocked ? 'disabled' : ''}>4 Wochen</button>
            </div>
          </section>
          <section class="panel wide">
            <h3>Freundschaftsspiel (zählt für deine Werte, nicht für die Rangliste)</h3>
            <div class="slots">
              <label>Gegner<select id="opp">${this.opponents.map((o) => `<option value="${o.id}">${esc(o.name)} · ${esc(o.tier)}</option>`).join('')}</select></label>
              <label>Format<select id="fmt"><option value="legs3">Erster auf 3 Legs</option><option value="legs5" selected>Erster auf 5 Legs</option><option value="sets2">2 Gewinnsätze</option></select></label>
              <div class="actions" style="align-self:end"><button class="primary" data-act="play" ${test ? 'disabled' : ''}>Match starten</button></div>
            </div>
          </section>
        </div>
      </main>`;
  }

  attrRow(a, prev) {
    const p = this.p;
    const v = p.ratings[a];
    const b = trainingBreakdown(p, a);
    const apt = traitsOf(p).aptitude[a];
    const mark = apt >= 1.15 ? '<span class="up" title="starke Veranlagung">▲</span>' : apt <= 0.87 ? '<span class="bad" title="schwache Veranlagung">▼</span>' : '';
    const pg = prev.gains[a] - prev.decay[a];
    const tip = `Ertrag pro Einheit ${signed(b.gain, 3)} = Basis ${b.base.toFixed(2)} · Talent ${b.talent.toFixed(2)} · Alter/Reife ${b.age.toFixed(2)} · Veranlagung ${b.aptitude.toFixed(2)} · Stufe ${b.level.toFixed(2)} · Luft zur Obergrenze ${b.headroom.toFixed(2)} · Frische ${b.fatigue.toFixed(2)} · Erfahrung ${b.experience.toFixed(2)}${decayPerWeek(a, p.age, agingOf(p)) > 0 ? ` · Abbau ${(decayPerWeek(a, p.age, agingOf(p)) * 52).toFixed(2)}/Jahr` : ''}. Der echte Ertrag schwankt von Woche zu Woche.`;
    return `<div class="arow" title="${esc(tip)}"><span>${ATTR_LABELS[a]} ${mark}</span><div class="mbar"><i style="width:${v}%"></i><u style="left:${capOf(p, a)}%"></u></div><b>${Math.round(v)}</b><em class="${pg < -0.001 ? 'bad' : pg > 0.001 ? 'up' : 'muted'}">${Math.abs(pg) < 0.005 ? '·' : signed(pg)}</em></div>`;
  }

  // Grobe Einordnung statt exakter Zahlen: Beginn und Tempo des Leistungsabfalls
  agingLabel() {
    const { onset, rate } = agingOf(this.p);
    const when = onset < 35 ? 'früher Beginn' : onset > 42 ? 'später Beginn' : 'normaler Beginn';
    const speed = rate < 0.8 ? 'langsamer Abbau' : rate > 1.25 ? 'schneller Abbau' : 'normaler Abbau';
    return `${when}, ${speed}`;
  }

  recoveryWord() {
    const r = traitsOf(this.p).recovery;
    return r >= 1.1 ? 'gut' : r <= 0.9 ? 'schwach' : 'durchschnittlich';
  }

  // Einordnung der persönlichen Eigenschaften in Worten (keine Zahlen: Scouting-Eindruck)
  traitsLabel() {
    const t = traitsOf(this.p);
    const dev = t.maturity <= -1.5 ? 'Frühentwickler' : t.maturity >= 2 ? 'Spätzünder' : 'normale Entwicklung';
    const frag = t.fragility >= 1.3 ? 'verletzungsanfällig' : t.fragility <= 0.75 ? 'robust' : 'normale Verletzungsanfälligkeit';
    const vol = t.volatility >= 1.25 ? 'sprunghafter Fortschritt' : t.volatility <= 0.8 ? 'gleichmäßiger Fortschritt' : 'normaler Fortschritt';
    const nerves = t.pressure <= 0.85 ? 'Big-Match-Spieler' : t.pressure >= 1.2 ? 'nervös unter Druck' : 'normales Druckverhalten';
    const wear = t.wear >= 1.15 ? 'Matches zehren stark' : t.wear <= 0.87 ? 'Matches zehren wenig' : null;
    const learn = t.learner >= 1.2 ? 'lernt viel aus Matches' : t.learner <= 0.8 ? 'lernt wenig aus Matches' : null;
    return [dev, `Erholung ${this.recoveryWord()}`, frag, vol, nerves, wear, learn].filter(Boolean).join(' · ');
  }

  formWord() {
    const f = this.p.formTrend ?? 0;
    return f >= 3 ? 'Hochform' : f >= 1 ? 'gut' : f > -1 ? 'normal' : f > -3 ? 'schwach' : 'Formtief';
  }

  reportBox(r) {
    const parts = ATTRS.filter((a) => r.gains[a] - r.decay[a] !== 0).map((a) => `${ATTR_LABELS[a]} ${signed(r.gains[a] - r.decay[a])}`);
    return `<div class="rep"><b>Letzte Woche:</b> ${parts.length ? parts.join(' · ') : 'keine Veränderung'}${r.breakthroughs?.length ? `<br><span class="up">Durchbruch: ${r.breakthroughs.map((a) => ATTR_LABELS[a]).join(', ')}!</span>` : ''}${r.newInjury ? `<br><span class="bad">Verletzung! ${r.injuredWeeks} Wochen Pause.</span>` : ''}${r.forcedRest ? '<br>Verletzungspause.' : ''}</div>`;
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
    else if (act === 'preset-balanced') this.setPlan(recommendedPlan(this.p));
    else if (act === 'preset-rest') this.setPlan(Array(SLOTS_PER_WEEK).fill('rest'));
    else if (act === 'tab-training') { this.tab = 'training'; this.render(); }
    else if (act === 'tab-welt') { this.tab = 'welt'; this.render(); }
    else if (act === 'tab-kalender') { this.tab = 'kalender'; this.render(); }
    else if (act === 'tab-finanzen') { this.tab = 'finanzen'; this.render(); }
    else if (act === 'tab-historie') { this.tab = 'historie'; this.render(); }
    else if (act === 'tab-ausruestung') { this.tab = 'ausruestung'; this.render(); }
    else if (act === 'job') this.finAct((f) => setJob(f, !f.job));
    else if (act === 'coach' || act === 'physio') this.finAct((f) => setStaff(f, act, Number(e.target.closest('[data-act]').dataset.level)));
    else if (act === 'offer-ok') this.finAct((f) => acceptOffer(f, Number(e.target.closest('[data-act]').dataset.id), this.world?.week ?? this.c.week));
    else if (act === 'offer-no') this.finAct((f) => declineOffer(f, Number(e.target.closest('[data-act]').dataset.id)));
    else if (act === 'buy') this.buy(e.target.closest('[data-act]').dataset);
    else if (act === 'enter') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), e.target.closest('[data-act]').dataset.ev); this.render(); }
    else if (act === 'leave') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), null); this.render(); }
    else if (act === 'log-save') this.saveLog();
    else if (act === 'test') this.onTest(this.c);
    else if (act === 'short') { this.c = { ...this.c, real: { ...this.c.real, short: !this.c.real.short } }; this.persist(); this.render(); }
    else if (act === 'world-play') this.onPlayWorld(this.c);
    else if (act === 'world-sim') this.simulate();
    else if (act.startsWith('rows-')) { this.rows = Number(act.slice(5)); this.render(); }
    else if (act === 'play') this.onPlay(this.root.querySelector('#opp').value, this.root.querySelector('#fmt').value, this.c);
  }

  setPlan(plan) { this.c = { ...this.c, plan }; this.persist(); this.render(); }

  // Zeitraffer hält an, sobald die Erschöpfung in den Verletzungsbereich kommt, eine Verletzung eintritt
  // oder ein Turnierspiel des Menschen ansteht.
  advance(n, careful = false) {
    if (this.pending()) return;
    let played = 0;
    for (let i = 0; i < n; i++) {
      const fin = finOf(this.c);
      const r = this.c.real ? { career: advanceRealWeek(this.c), report: { fatigueAfter: 0 } } : playWeek(this.c, effectivePlan(fin, this.c.plan), trainingOpts(fin));
      this.c = r.career;
      this.last = this.c.real ? null : r.report;
      played++;
      this.persist();
      if (this.world && this.onStep) {
        const s = this.onStep(this.c);
        this.world = s.world;
        if (s.career) this.c = s.career;
        if (s.pending) break;
      }
      if (careful && (r.report.newInjury || r.report.fatigueAfter >= TRAINING.injuryFatigue)) break;
    }
    this.persist();
    this.render();
  }

  /** Offenes Turnierspiel des Menschen (aus der gespeicherten Welt) oder null. */
  pending() { return this.world ? pendingOf(this.world) : null; }

  simulate() {
    const r = this.onSimWorld(this.c);
    this.c = r.career;
    this.world = r.world;
    this.persist();
    this.render();
  }

  pendingPanel() {
    const pm = this.pending();
    if (!pm) return '';
    const o = pm.opponent;
    const f = pm.fmt;
    const fmtText = f.setsToWin > 1 ? `${f.setsToWin} Gewinnsätze zu ${f.legsToWinSet} Legs${f.twoClear ? ', Entscheidungssatz mit zwei Legs Vorsprung' : ''}` : `erster auf ${f.legsToWinSet} Legs`;
    const injured = this.p.injuredWeeks > 0;
    return `<section class="panel wide pending">
      <h3>Turnierspiel wartet: ${esc(pm.tournament)}, ${esc(pm.round)}</h3>
      <p>Du gegen <b>${esc(o.name)}</b> (${Math.floor(o.age)}, Ø ${fmt1(overall(o.ratings))}) · ${fmtText}</p>
      <p class="muted small">Die Turnierwoche läuft erst weiter, wenn dein Spiel entschieden ist. „Simulieren“ nutzt das schnelle Modell (Druck, Verschleiß und Konstanz fließen dort nicht ein).</p>
      <div class="actions"><button class="primary" data-act="world-play">Spielen</button><button data-act="world-sim">Simulieren</button></div>
    </section>`;
  }

  tabs() {
    const cash = `<span class="cash ${finOf(this.c).cash < 0 ? 'bad' : ''}" title="Kasse">${eur(finOf(this.c).cash)}</span>`;
    if (!this.world) return cash;
    return `${cash}<button class="${this.tab === 'training' ? 'primary' : ''}" data-act="tab-training">${this.c.real ? 'Logbuch' : 'Training'}</button><button class="${this.tab === 'kalender' ? 'primary' : ''}" data-act="tab-kalender">Kalender</button><button class="${this.tab === 'finanzen' ? 'primary' : ''}" data-act="tab-finanzen">Finanzen</button><button class="${this.tab === 'historie' ? 'primary' : ''}" data-act="tab-historie">Historie</button>${this.c.real ? '' : `<button class="${this.tab === 'ausruestung' ? 'primary' : ''}" data-act="tab-ausruestung">Ausrüstung</button>`}<button class="${this.tab === 'welt' ? 'primary' : ''}" data-act="tab-welt">Welt</button>`;
  }

  renderWorld() {
    const w = this.world;
    const p = this.p;
    const table = rankTable(w.players, w.ledger, w.week, w.cards);
    const byId = new Map(w.players.map((x) => [x.id, x]));
    const country = (c) => COUNTRIES.find((k) => k.code === c)?.name ?? c;
    const me = overall(p.ratings);
    const others = w.players.filter((x) => !x.human);
    const sRank = strengthRank(others, p.ratings);
    const cutoff = others.map((x) => overall(x.ratings)).sort((a, b) => b - a)[TOUR_CARDS - 1];
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} €`;
    const rows = table.slice(0, this.rows).map((r) => {
      const x = byId.get(r.id);
      return `<tr class="${x.human ? 'me' : r.tourCard ? '' : 'muted'}"><td>${r.rank}</td><td>${esc(x.name)}</td><td>${esc(country(x.country))}</td><td>${Math.floor(x.age)}</td><td>${Math.round(overall(x.ratings))}</td><td>${eur(r.money)}</td></tr>`;
    }).join('');
    const hist = [...w.history].reverse().slice(0, 8).map((h) => `<li>Jahr ${h.year}: <b>${esc(h.number1.name)}</b> (${eur(h.number1.money)})</li>`).join('');
    const news = [...w.news].reverse().slice(0, 12).map((n) => `<li><span class="muted">W${n.week}</span> ${esc(n.text)}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>Welt</h1><span class="muted">Woche ${w.week} · ${w.players.length} aktive Spieler · Rangliste = Preisgeld der letzten 24 Monate</span></div>
          <div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div>
        </header>
        <div class="cgrid">
          <section class="panel wide">
            <h3>Deine Stärke im Vergleich</h3>
            <p>${esc(p.name)}: Ø <b>${fmt1(me)}</b> · Stärke-Rang <b>${sRank}</b> von ${others.length + 1} · Tourkarten-Grenze (Platz ${TOUR_CARDS} nach Stärke): Ø ${fmt1(cutoff)}${me >= cutoff ? ' <span class="up">→ Du bist stark genug für die Tourkarte.</span>' : ''}</p>
            ${this.standing(table)}
          </section>
          <section class="panel wide">
            <h3>Weltrangliste</h3>
            <table class="stats ranking"><thead><tr><th>#</th><th>Name</th><th>Land</th><th>Alter</th><th>Ø</th><th>Preisgeld 24 Mon.</th></tr></thead><tbody>${rows}</tbody></table>
            <div class="actions"><button data-act="rows-40" ${this.rows === 40 ? 'disabled' : ''}>Top 40</button><button data-act="rows-128" ${this.rows === 128 ? 'disabled' : ''}>Tourkarten (128)</button><button data-act="rows-9999" ${this.rows > 128 ? 'disabled' : ''}>Alle</button></div>
            <p class="muted small">Graue Zeilen haben keine Tourkarte (${RANK_CARDS} Plätze über das Preisgeld, bis zu 64 weitere über die Q-School).</p>
          </section>
          <section class="panel"><h3>Nachrichten</h3><ul class="log">${news || '<li class="muted">Noch nichts passiert.</li>'}</ul></section>
          <section class="panel"><h3>Nummer 1 der Jahre</h3><ul class="log">${hist || '<li class="muted">Erste Jahreswertung nach 52 Wochen.</li>'}</ul></section>
        </div>
      </main>`;
  }

  finAct(fn) {
    try { this.c = { ...this.c, fin: fn(finOf(this.c)) }; } catch (err) { this.notice = err.message; }
    this.persist();
    this.render();
  }

  buy(d) {
    const part = d.kind === 'barrel' ? { weight: Number(d.value), tier: Number(d.tier) } : d.kind === 'flight' ? { shape: d.value, tier: Number(d.tier) } : { length: d.value, tier: Number(d.tier) };
    try { this.c = buyGear(this.c, d.kind, part); this.notice = null; } catch (err) { this.notice = err.message; }
    this.persist();
    this.render();
  }

  renderFinance() {
    const fin = finOf(this.c);
    const last = fin.last;
    const active = staffActive(fin);
    const staffRow = (kind, label) => `<div class="slots"><b>${label}</b> ${STAFF[kind].map((s, i) => `<button class="${fin[kind] === i ? 'primary' : ''}" data-act="${kind}" data-level="${i}">${esc(s.name)}${s.cost ? ` · ${eur(s.cost)}/Wo.` : ''}</button>`).join('')}</div>`;
    const sponsors = fin.sponsors.map((s) => `<li><b>${esc(s.name)}</b>: ${eur(s.weekly)} pro Woche, Titelprämie ${eur(s.bonus)}, nur solange du Weltrangliste ≤ ${s.maxRank} hältst (bis Woche ${s.until})</li>`).join('');
    const offers = fin.offers.map((o) => `<li><b>${esc(o.name)}</b>: ${eur(o.weekly)} pro Woche, Titelprämie ${eur(o.bonus)}, Bedingung Weltrangliste ≤ ${o.maxRank}, ${o.length} Wochen <span class="muted">(Angebot bis Woche ${o.validUntil})</span> <button data-act="offer-ok" data-id="${o.id}" ${fin.sponsors.length >= MAX_SPONSORS ? 'disabled' : ''}>Annehmen</button> <button data-act="offer-no" data-id="${o.id}">Ablehnen</button></li>`).join('');
    const items = last ? last.items.map((i) => `<li class="${i.amount < 0 ? 'bad' : 'up'}">${i.amount < 0 ? '−' : '+'}${eur(Math.abs(i.amount))} <span class="muted">${esc(i.label)}</span></li>`).join('') : '';
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Finanzen</h1><span class="muted">${esc(this.p.name)} · Ruf ${Math.round(fin.reputation)}/100</span></div><div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div></header>
        <div class="cgrid">
          <section class="panel wide">
            <h3>Kasse: <span class="${fin.cash < 0 ? 'bad' : ''}">${eur(fin.cash)}</span></h3>
            ${fin.cash < 0 ? '<p class="bad">Pleite: Trainer und Physio sind ausgesetzt, kostenpflichtige Turniere sind gesperrt, bis die Kasse wieder im Plus ist. Nebenjob, günstige Turniere und Preisgeld bringen dich zurück.</p>' : ''}
            <p class="muted small">Fixkosten pro Woche: ${eur(weeklyCost(fin))} (Lebenshaltung ${eur(LIVING)}${active ? '' : ', Staff ausgesetzt'}). Insgesamt gewonnen: Preisgeld ${eur(fin.totals.prize)}, Sponsoren ${eur(fin.totals.sponsor)}, Nebenjob ${eur(fin.totals.job)}; ausgegeben ${eur(fin.totals.spent)}.</p>
            ${last ? `<p class="small"><b>Letzte Woche:</b> ${last.net >= 0 ? '+' : '−'}${eur(Math.abs(last.net))}</p><ul class="log">${items}</ul>` : '<p class="muted small">Noch keine Abrechnung: sie läuft nach jeder gespielten Woche.</p>'}
            ${last?.forcedJob ? '<p class="bad small">Die Kasse war leer: du arbeitest wieder nebenher.</p>' : ''}
            ${last?.ended?.length ? `<p class="bad small">Vertrag beendet: ${last.ended.map((e) => `${esc(e.name)} (${esc(e.why)})`).join(', ')}</p>` : ''}
          </section>
          <section class="panel">
            <h3>Nebenjob</h3>
            <p class="small">${fin.job ? `Du arbeitest nebenher: +${eur(JOB_PAY)} pro Woche${this.c.real ? '.' : `, dafür fallen die letzten ${JOB_REST_SLOTS} Trainingstage aus (Sa, So werden Ruhe).`}` : 'Du bist Vollzeit-Spieler: volle Trainingswoche, aber kein Zusatzeinkommen.'}</p>
            <div class="actions"><button data-act="job">${fin.job ? 'Job kündigen' : 'Wieder arbeiten'}</button></div>
          </section>
          ${this.c.real ? '' : `<section class="panel">
            <h3>Trainer und Physio</h3>
            <p class="muted small">Trainer erhöht den Trainingsertrag (bis +16 %), Physio verbessert Erholung und senkt die Verletzungsanfälligkeit. Beide werden bei negativer Kasse ausgesetzt.</p>
            ${staffRow('coach', 'Trainer')}${staffRow('physio', 'Physio')}
          </section>`}
          <section class="panel wide">
            <h3>Sponsoren (${fin.sponsors.length}/${MAX_SPONSORS})</h3>
            <ul class="log">${sponsors || '<li class="muted">Keine Verträge.</li>'}</ul>
            <h3>Angebote</h3>
            <ul class="log">${offers || '<li class="muted">Aktuell keine Angebote. Neue kommen etwa alle 8 Wochen, bessere mit höherem Ruf (Erfolge und Weltranglistenplatz).</li>'}</ul>
          </section>
        </div>
      </main>`;
  }

  renderHistory() {
    const matches = this.c.matches ?? [];
    const rec = recordsOf(matches);
    const h2h = headToHead(matches);
    const titles = titlesOf(this.world?.results);
    const pct = (v) => (v === null ? '–' : `${Math.round(v * 100)} %`);
    const tile = (label, value, sub = '') => `<div class="tile"><span>${label}</span><b>${value}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
    const tiles = [
      tile('Matches', rec.played, `${rec.won} Siege · ${rec.lost} Niederlagen`),
      tile('Siegquote', pct(rec.winRate)),
      tile('Serie', rec.streak, `längste ${rec.longestStreak}`),
      tile('Bester Match-Average', rec.bestAvg ? fmt1(rec.bestAvg.value) : '–', rec.bestAvg ? `Woche ${rec.bestAvg.week} gegen ${esc(rec.bestAvg.name)}` : ''),
      tile('Höchstes Finish', rec.highestFinish ? rec.highestFinish.value : '–', rec.highestFinish ? `Woche ${rec.highestFinish.week}` : ''),
      tile('Bestes Leg', rec.bestLeg ? `${rec.bestLeg.value} Darts` : '–', rec.bestLeg ? `Woche ${rec.bestLeg.week}` : ''),
      tile('180er', rec.total180, rec.most180 ? `meiste in einem Match: ${rec.most180.value}` : ''),
      tile('Titel', titles.length, titles.length ? esc(titles.at(-1).name) : ''),
    ].join('');
    const trend = this.c.real ? trendOf(this.c.real, matches) : null;
    const avgChart = trend ? lineChart({ title: 'Verlauf des geschätzten Averages', minSpan: 12, points: trend.points.map((p) => ({ week: p.week, v: p.avg })), dots: trend.dots.map((d) => ({ week: d.week, v: d.avg, won: d.won, label: `Woche ${d.week}: Ø ${fmt1(d.avg)} (${d.won ? 'Sieg' : 'Niederlage'})` })) }) : '';
    const dblChart = trend ? lineChart({ title: 'Verlauf der geschätzten Doppelquote', minSpan: 0.1, fmt: (v) => `${(v * 100).toFixed(1).replace('.', ',')} %`, points: trend.points.map((p) => ({ week: p.week, v: p.dbl })) }) : '';
    const rows = h2h.slice(0, 12).map((e) => `<tr><td>${esc(e.name)}${e.rival ? ' <span class="tag">Rivale</span>' : ''}</td><td>${e.played}</td><td>${e.won}–${e.lost}</td><td>${e.legsFor}:${e.legsAgainst}</td><td>${e.form}</td></tr>`).join('');
    const list = recent(matches, 12).map((m) => `<li><span class="muted">W${m.week}</span> <b class="${m.won ? 'up' : 'bad'}">${m.won ? 'S' : 'N'}</b> ${esc(m.name)} ${m.legs[0]}:${m.legs[1]}${m.ev ? ` <span class="muted small">${esc(m.ev)}${m.round ? `, ${esc(m.round)}` : ''}${m.friendly ? ', Freundschaftsspiel' : ''}</span>` : m.friendly ? ' <span class="muted small">Freundschaftsspiel</span>' : ''}${m.avg !== undefined ? ` <span class="muted small">Ø ${fmt1(m.avg)}</span>` : ''}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Historie</h1><span class="muted">${esc(this.p.name)} · Woche ${this.c.week}</span></div><div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div></header>
        <div class="cgrid">
          <section class="panel wide"><h3>Bestwerte</h3><div class="tiles">${tiles}</div>${matches.length ? '' : '<p class="muted small">Noch keine Matches. Jedes gespielte oder simulierte Match landet hier.</p>'}</section>
          ${trend ? `<section class="panel"><h3>Average (geschätzt)</h3>${avgChart}<p class="muted small">Linie: Schätzwert aus allen Würfen, neuere zählen mehr. ● Sieg, ○ Niederlage: Average im einzelnen Match.</p></section>
          <section class="panel"><h3>Doppelquote (geschätzt)</h3>${dblChart}<p class="muted small">Treffer je Doppelversuch. Mit wenigen Versuchen schwankt der Wert stark.</p></section>` : ''}
          <section class="panel wide"><h3>Bilanz gegen Gegner</h3>
            ${rows ? `<table class="stats"><thead><tr><th>Gegner</th><th>Duelle</th><th>S–N</th><th>Legs</th><th>Form</th></tr></thead><tbody>${rows}</tbody></table><p class="muted small">Rivale: ab ${3} Duellen. Form: die letzten fünf Duelle (S Sieg, N Niederlage), älteste links.</p>` : '<p class="muted small">Noch keine Duelle.</p>'}</section>
          <section class="panel wide"><h3>Letzte Matches</h3><ul class="log">${list || '<li class="muted">Noch keine.</li>'}</ul></section>
          ${titles.length ? `<section class="panel wide"><h3>Titel</h3><ul class="log">${titles.slice(-12).reverse().map((t) => `<li><span class="muted">W${t.week}</span> <b>${esc(t.name)}</b>${t.prize ? `, ${eur(t.prize)}` : ''}</li>`).join('')}</ul></section>` : ''}
        </div>
      </main>`;
  }

  renderGear() {
    const gear = gearOf(this.c);
    const prefs = gearPrefs(this.c.seed);
    const feel = gearFeel(gear, prefs);
    const fin = finOf(this.c);
    const off = gearOffsets(gear, prefs);
    const sg = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1).replace('.', ',')}`;
    const cls = (w) => (w === 'sehr gut' || w === 'gut' ? 'up' : w === 'mäßig' ? '' : 'bad');
    const shop = (kind, label, options) => `<div class="panel"><h3>${label}: ${esc(describePart(kind, gear[kind]))} <span class="${cls(feel[kind])}">· Gefühl: ${feel[kind]}</span></h3>${GEAR_TIERS.map((t, tier) => `<div class="slots"><b>${t}</b> ${options.map((o) => `<button data-act="buy" data-kind="${kind}" data-value="${o.value}" data-tier="${tier}" ${fin.cash < partPrice(kind, tier) ? 'disabled' : ''} title="${eur(partPrice(kind, tier))}">${o.label}</button>`).join('')} <span class="muted small">${eur(partPrice(kind, tier))}</span></div>`).join('')}</div>`;
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Ausrüstung</h1><span class="muted">${esc(this.p.name)} · Kasse ${eur(fin.cash)}</span></div><div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div></header>
        <div class="cgrid">
          <section class="panel wide">
            <h3>Wirkung im Match</h3>
            <p class="small">Scoring ${sg(off.scoring)} · Doppel ${sg(off.doubles)} · Konstanz ${sg(off.consistency)} Punkte (zusätzlich zu den Attributen, nur im Match).</p>
            <p class="muted small">Jeder Spieler hat verborgene Vorlieben bei Gewicht, Flight-Form und Shaft-Länge. Das „Gefühl“ zeigt, wie gut die aktuellen Teile passen; die Vorlieben selbst erfährst du nur durch Ausprobieren, und jeder Wechsel kostet Geld. Hochwertigere Teile geben nur einen kleinen Bonus und ersetzen die Passung nicht. Gesamtwirkung: wenige Punkte, etwa ein Trainingsjahr.</p>
            ${this.notice ? `<p class="bad small">${esc(this.notice)}</p>` : ''}
          </section>
          ${shop('barrel', 'Barrel', BARREL_WEIGHTS.map((w) => ({ value: w, label: `${w} g` })))}
          ${shop('flight', 'Flight', FLIGHTS.map((f) => ({ value: f, label: FLIGHT_LABELS[f] })))}
          ${shop('shaft', 'Shaft', SHAFTS.map((x) => ({ value: x, label: SHAFT_LABELS[x] })))}
        </div>
      </main>`;
  }

  standing(table) {
    const me = table.find((r) => r.id === HUMAN_ID);
    if (!me) return '';
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} €`;
    const q = this.world.qualified.includes(HUMAN_ID);
    const until = this.world.cards[HUMAN_ID];
    return `<p>Weltrangliste: Platz <b>${me.rank}</b> (${eur(me.money)}) · ${me.tourCard ? `<span class="up">Tourkarte${me.rank > RANK_CARDS && until ? ` (Q-School, bis Woche ${until})` : ''}</span>` : 'keine Tourkarte'}${q ? ' · <span class="up">für die WM qualifiziert</span>' : ''}</p>`;
  }

  renderCalendar() {
    const w = this.world;
    const table = rankTable(w.players, w.ledger, w.week, w.cards);
    const cal = humanCalendar(w, 10);
    const p = this.p;
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} €`;
    const rows = cal.map((c) => {
      const items = c.events.map((e) => {
        const tier = TIER_NAMES[e.ev.tier];
        const cost = eventCost(e.id);
        const afford = canAfford(finOf(this.c), e.id);
        const btn = e.entered
          ? `<span class="up">✓ angemeldet</span> <button data-act="leave" data-week="${c.week}">Abmelden</button>`
          : e.ok && afford ? `<button data-act="enter" data-week="${c.week}" data-ev="${e.id}">Anmelden</button>` : `<span class="muted small">${e.ok ? `zu wenig Geld (kostet ${eur(cost)})` : esc(e.reason)}</span>`;
        return `<li class="${e.ok ? '' : 'muted'}"><b>${esc(e.ev.name)}</b> <span class="muted small">${tier} · ${e.ev.size} Plätze · ${esc(e.ev.entry)}${cost ? ` · Kosten ${eur(cost)}` : ''}</span><br><span class="muted small">Modus: ${esc(describeFormat(e.ev))}</span><br>${btn}</li>`;
      }).join('');
      return `<tr><td class="nowrap">${c.week === w.week ? '<b>diese Woche</b>' : `Woche ${c.week}`}<br><span class="muted small">Jahr ${Math.floor(c.week / 52) + 1}, KW ${c.yearWeek + 1}</span></td><td><ul class="log">${items}</ul></td></tr>`;
    }).join('');
    const results = [...w.results].reverse().filter((r) => r.human || r.tier >= 2).slice(0, 14).map((r) => `<li><span class="muted">W${r.week}</span> <b>${esc(r.name)}</b>${r.winner ? `: ${esc(r.winner)}${r.finalist ? ` vor ${esc(r.finalist)}` : ''}` : ` (${r.survivors} ${r.id === 'qschool' ? 'Tourkarten' : 'Qualifizierte'})`}${r.human ? ` · <span class="${r.winnerId === HUMAN_ID ? 'up' : ''}">Du: ${esc(r.human.text)}${r.human.prize ? `, ${eur(r.human.prize)}` : ''}</span>` : ''}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>Turnierkalender</h1><span class="muted">${esc(p.name)} · Woche ${w.week}</span></div>
          <div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div>
        </header>
        <div class="cgrid">
          <section class="panel wide">
            <h3>Dein Stand</h3>
            ${this.standing(table)}
            ${p.injuredWeeks > 0 ? `<p class="bad small">Verletzt (noch ${p.injuredWeeks} Wochen): du kannst nicht starten, Anmeldungen verfallen.</p>` : ''}
            <p class="muted small">Pro Woche kannst du bei einem Turnier antreten. Turniere sind K.-o.-Systeme: jede Runde ist ein Spiel, das du selbst spielst oder simulierst. Wer Preisgeld sammelt, steigt in der Rangliste; die Top ${RANK_CARDS} haben die Tourkarte (Pro Open), dazu gibt es Karten über die Q-School (Woche 2 und 28 jedes Jahres).</p>
          </section>
          <section class="panel wide"><h3>Nächste Wochen</h3>
            <table class="stats cal"><tbody>${rows}</tbody></table>
          </section>
          <section class="panel wide"><h3>Letzte Ergebnisse</h3><ul class="log">${results || '<li class="muted">Noch keine Ergebnisse.</li>'}</ul></section>
        </div>
      </main>`;
  }

  persist() { this.onSave(this.c); }
  destroy() { this.root.removeEventListener('click', this.onClick); this.root.innerHTML = ''; }
}
