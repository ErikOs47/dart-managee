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
import { COUNTRIES } from '../core/names.js';
import { esc, fmt1 } from './dom.js';

export const CAREER_KEY = 'darts:career';

const stars = (v) => '★'.repeat(Math.round(v / 20)) + '☆'.repeat(5 - Math.round(v / 20));
const signed = (n, d = 2) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(d).replace('.', ',')}`;

export class TrainingView {
  constructor(root, career, { onSave, onExit, onPlay, opponents, world, onStep, onEnter, onPlayWorld, onSimWorld }) {
    this.root = root;
    this.c = career;
    this.world = world;     // Welt (Phase 3) oder null
    this.onStep = onStep;   // (Karriere) → { world, pending }: eine Weltwoche; hält an, wenn ein Spiel des Menschen ansteht
    this.onEnter = onEnter; // (Woche, Turnier-ID | null) → neue Welt: Anmeldung
    this.onPlayWorld = onPlayWorld; // (Karriere) → startet das offene Turnierspiel im Matchbildschirm
    this.onSimWorld = onSimWorld;   // (Karriere) → { career, world }: offenes Spiel simulieren
    this.tab = 'training';
    this.rows = 40;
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
    return advanceWeek(this.p, this.c.plan, createRng(1), { noise: false }).report;
  }

  render() {
    if (this.tab === 'welt' && this.world) return this.renderWorld();
    if (this.tab === 'kalender' && this.world) return this.renderCalendar();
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
    else if (act === 'enter') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), e.target.closest('[data-act]').dataset.ev); this.render(); }
    else if (act === 'leave') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), null); this.render(); }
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
      const r = playWeek(this.c);
      this.c = r.career;
      this.last = r.report;
      played++;
      this.persist();
      if (this.world && this.onStep) {
        const s = this.onStep(this.c);
        this.world = s.world;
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
    if (!this.world) return '';
    return `<button class="${this.tab === 'training' ? 'primary' : ''}" data-act="tab-training">Training</button><button class="${this.tab === 'kalender' ? 'primary' : ''}" data-act="tab-kalender">Kalender</button><button class="${this.tab === 'welt' ? 'primary' : ''}" data-act="tab-welt">Welt</button>`;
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
        const btn = e.entered
          ? `<span class="up">✓ angemeldet</span> <button data-act="leave" data-week="${c.week}">Abmelden</button>`
          : e.ok ? `<button data-act="enter" data-week="${c.week}" data-ev="${e.id}">Anmelden</button>` : `<span class="muted small">${esc(e.reason)}</span>`;
        return `<li class="${e.ok ? '' : 'muted'}"><b>${esc(e.ev.name)}</b> <span class="muted small">${tier} · ${e.ev.size} Plätze · ${esc(e.ev.entry)}</span><br><span class="muted small">Modus: ${esc(describeFormat(e.ev))}</span><br>${btn}</li>`;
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
