// Spieler- und Trainingsansicht (Phase 2). Zeigt nur an; alle Regeln liegen in core/player.js.
import { overall } from '../core/player.js';
import { rankTable, strengthRank, TOUR_CARDS } from '../core/ranking.js';
import { humanCalendar, isEntered, pendingOf, HUMAN_ID } from '../core/world.js';
import { TIER_NAMES, RANK_CARDS, describeFormat, EVENTS, PRIORITY, prizeTable, slotOf, weekEvents, eventInfo, weekShows } from '../core/calendar.js';
import { monthOfWeek, monthRows, monthLabel, weekRange, dayRange, weekNo, weekTag, DOW } from '../core/gamecal.js';
import { finOf, canAfford, canAffordExhibition, eventCost, weeklyCost, acceptOffer, declineOffer, setJob, MAX_SPONSORS, LIVING, JOB_PAY } from '../core/economy.js';
import { countryName } from '../core/names.js';
import { CATALOG, measureOf } from '../core/drills.js';
import { estimate, practiceSession, recordSession, advanceRealWeek, needsTest, TEST_LEGS } from '../core/reallife.js';
import { recordsOf, headToHead, recent, titlesOf, trendOf } from '../core/history.js';
import { PERIODS, KINDS, select, aggregate, bySeason, delta, seasonOf } from '../core/mystats.js';
import { winnerEvents, winnersOf, titleTable, earnTable, seasonRace, profile, fieldStats, yearOf } from '../core/worldstats.js';
import { SCALES, makeScale, withCurve, scaleSummary, scaleRating, avgFromRating } from '../core/scale.js';
import { lineChart } from './chart.js';
import { progress, METRICS, METRIC_ORDER, RANGES, rangeName, formatMetric } from '../core/progress.js';
import { spark, trend } from './spark.js';
import { LIGA_NAME, DIVISIONS, OFFSETS, UP, active, joinLiga, leaveLiga, forfeitLiga, nextFixture, dueFixture, fixtures, tableOf, ligaPlayer, nameOf, played } from '../core/liga.js';
import { ask, esc, fmt1, info, redraw, toast } from './dom.js';
import { SOUND_OPTIONS, setSoundPref, soundPrefs } from './sound.js';

export const CAREER_KEY = 'darts:career';

const eur = (n) => `${n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString('de-DE')} £`;

/** Saisonabschluss der Liga in einer Zeile. */
export const seasonText = (e) => `${DIVISIONS[e.div].name}: Platz ${e.rank}${e.move > 0 ? `, Aufstieg in die ${DIVISIONS[e.div + 1].name}` : e.move < 0 ? `, Abstieg in die ${DIVISIONS[e.div - 1].name}` : ''}${e.prize ? `, ${eur(e.prize)}` : ''}`;
const LIGA_INFO = `Fünf Klassen von der Kneipenliga bis zur Bundesliga, je acht Spieler, Hin- und Rückrunde (${OFFSETS.length} Spieltage). Die ersten ${UP} steigen auf, die letzten ${UP} ab. Ligaspiele laufen neben den Turnieren: In einer Woche geht beides. Sie zählen für deine Werte, nicht für die Weltrangliste. Sagst du ab, wird das Spiel als Niederlage gewertet.`;

/** Das Turnier, das für den Menschen zählt: angemeldet, sonst das höchste, bei dem er antreten darf, sonst das höchste. */
export function mainEvent(events) {
  const byTier = [...events].sort((a, b) => b.ev.tier - a.ev.tier);
  return events.find((e) => e.entered) ?? byTier.find((e) => e.ok) ?? byTier[0];
}

/** Angemeldete Turniere einer Woche in Reihenfolge der Tage. */
const enteredOf = (events) => events.filter((e) => e.entered).sort((a, b) => a.at.day - b.at.day);

const ICONS = {
  heute: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
  training: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  kalender: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  historie: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  welt: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>',
  inbox: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6.5L20 7"/>',
  liga: '<path d="M5 8.5h10.5V19a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 19zM15.5 11H18a1.8 1.8 0 0 1 1.8 1.8v2.4A1.8 1.8 0 0 1 18 17h-2.5M8.5 12v5M12 12v5M5 8.5a2.4 2.4 0 0 1 1.6-4 3.4 3.4 0 0 1 6-.4 2.4 2.4 0 0 1 2.9 4.4"/>',
  finanzen: '<path d="M16.5 7.5A4 4 0 0 0 9 9.2V17c0 1.6-.9 2.6-2.5 3h11M6.5 13H14"/>',
};
const TEST_INFO = 'Bevor es losgeht, ermittelt die App deinen Average und deine Doppelquote. Du wirfst allein am Board und tippst jede Aufnahme ein; ohne Gegner kommt jedes Leg bis zum Finish. Das Spiel läuft erst danach weiter.';
const svgIcon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;

export const REAL_TEXT = 'Rund 260 echte Profis mit Land, Alter, Preisgeld und Average (Stand Januar 2027) ersetzen die erfundenen Spieler. Deine Karriere, Kasse, Statistiken, dein Preisgeld und deine Tourkarte bleiben. Siegerlisten und Jahreswertungen der erfundenen Spieler und offene Exhibition-Einladungen entfallen.';

export class TrainingView {
  constructor(root, career, { onTest, onSave, onExit, onPlay, opponents, world, onStep, onEnter, onPlayWorld, onPlayLiga, onLigaSkip, onRealPros, onExhibition, onDrill, openMatch = null, openDrill = null, onResume, onResumeDrill }) {
    this.root = root;
    this.c = career;
    this.world = world;     // Welt (Phase 3) oder null
    this.onStep = onStep;   // (Karriere) → { world, pending }: eine Weltwoche; hält an, wenn ein Spiel des Menschen ansteht
    this.onRealPros = onRealPros; // erfundene Spieler gegen echte Profis tauschen
    this.onEnter = onEnter; // (Woche, Turnier-ID | null) → neue Welt: Anmeldung
    this.onExhibition = onExhibition; // (Einladungs-ID, Karriere) → startet die Exhibition
    this.onDrill = onDrill;           // ('scoring' | 'bobs27', Karriere) → startet ein Trainingsspiel
    this.onPlayWorld = onPlayWorld; // (Karriere) → startet das offene Turnierspiel im Matchbildschirm
    this.onPlayLiga = onPlayLiga;     // (Karriere) → startet das Ligaspiel dieser Woche
    this.onLigaSkip = onLigaSkip;     // Ligaspiel abgesagt: angefangenes Match verwerfen
    this.ldiv = null;                 // Liga: angezeigte Klasse (null = deine)
    this.openMatch = openMatch;       // { title, sub, world }: angefangenes Match oder null
    this.openDrill = openDrill;       // { title, sub }: angefangene Übung oder null
    this.onResume = onResume;
    this.onResumeDrill = onResumeDrill;
    this.tab = 'dashboard';
    this.calMonth = null;  // Kalender: angezeigter Monat (Index) und gewählte Woche
    this.calSel = null;
    this.metric = null;    // Training: geöffnete Kennzahl (Detailseite)
    this.range = '13w';    // Training: Zeitraum der Fortschrittskarten
    this.period = 'all';   // Meine Karriere: Zeitraum und Art der Matches
    this.kind = 'all';
    this.wtab = 'oom';     // Welt: Unterseite, Sortierung, gewähltes Profil, Turnier
    this.wsort = 'rank';
    this.profileId = null;
    this.wev = 'worlds';
    this.rows = 40;
    this.onTest = onTest;   // Real-Life: startet die Testphase
    this.onSave = onSave;
    this.onExit = onExit;
    this.onPlay = onPlay;
    this.opponents = opponents;
    this.onClick = (e) => this.handleClick(e);
    this.root.addEventListener('click', this.onClick); // einmalig (Delegation), render() ersetzt nur den Inhalt
    this.bindSwipe();
    this.render();
  }

  get p() { return this.c.player; }

  /** Angezeigte Woche: die der Welt. Die Karriere zählt während eines offenen Turnierspiels schon eine Woche weiter. */
  get week() { return this.world?.week ?? this.c.week; }

  render() {
    const page = `${this.tab}/${this.metric ?? ''}/${this.wtab}`;
    const same = page === this.page;
    this.page = page;
    this.root.classList.toggle('still', same); // Auftritt nur bei einem neuen Bild
    const draw = () => { this.renderPage(); this.root.insertAdjacentHTML('beforeend', this.navbar()); };
    if (same) redraw(this.root, draw); else draw();
    this.root.dataset.tab = this.tab;
  }

  /** Bereich wechseln und oben beginnen. */
  go(tab) {
    this.tab = tab;
    this.metric = null;
    this.ldiv = null;
    this.notice = null;
    this.render();
    window.scrollTo(0, 0);
  }

  /** Untere Navigation: fünf Hauptbereiche; Posteingang und Finanzen gehören zu „Heute“. */
  navbar() {
    const items = [['heute', 'Heute', 'dashboard'], ['training', 'Training', 'training'], ['kalender', 'Kalender', 'kalender'], ['historie', 'Karriere', 'historie'], ['welt', 'Welt', 'welt']];
    const cur = ['inbox', 'finanzen', 'liga'].includes(this.tab) ? 'dashboard' : this.tab;
    return `<nav class="tabbar" aria-label="Hauptnavigation">${items.map(([k, l, t]) => `<button data-act="tab-${t}" class="${cur === t ? 'on' : ''}" ${cur === t ? 'aria-current="page"' : ''}>${svgIcon(k)}<span>${l}</span></button>`).join('')}</nav>`;
  }

  renderPage() {
    if (this.tab === 'training') return this.metric ? this.renderMetric() : this.renderTraining();
    if (this.tab === 'inbox') return this.renderInbox();
    if (this.tab === 'welt' && this.world) return this.renderWorld();
    if (this.tab === 'kalender' && this.world) return this.renderCalendar();
    if (this.tab === 'liga') return this.renderLiga();
    if (this.tab === 'finanzen') return this.renderFinance();
    if (this.tab === 'historie') return this.renderHistory();
    return this.renderDashboard();
  }

  saveLog() {
    const v = (id) => this.root.querySelector(id)?.value;
    try {
      const s = practiceSession(this.c.week, { darts: v('#l-darts'), points: v('#l-points'), tries: v('#l-tries'), hits: v('#l-hits'), c180: v('#l-180') });
      this.c = recordSession(this.c, s);
      this.notice = null;
      this.persist();
      for (const f of this.root.querySelectorAll('.logform input')) f.value = '';
      toast('Einheit gespeichert', 'good');
    } catch (err) { this.notice = err.message; }
    this.render();
  }

  renderTraining() {
    const p = this.p;
    const real = this.c.real;
    const tested = estimate(real, this.c.week).known;
    const test = needsTest(real);
    const hist = [...real.sessions].reverse().slice(0, 8).map((s) => `<li><span class="muted">${weekTag(s.week)}</span> ${s.kind === 'match' ? (s.liga ? 'Ligaspiel' : s.friendly ? 'Trainingsmatch' : 'Match') : s.kind === 'test' ? 'Testphase' : s.kind === 'drill' ? s.name : 'Training'}: ${s.darts} Darts${s.dblOnly || s.info ? '' : `, Ø ${fmt1((s.points / s.darts) * 3)}`}${s.tries ? `, Doppel ${s.hits}/${s.tries}` : ''}${s.c180 ? `, ${s.c180}× 180` : ''}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>Training</h1><span class="muted">${esc(p.name)} · Woche ${weekNo(this.week)}</span></div>
          <div class="actions">${this.tabs()}</div>
        </header>
        <div class="cgrid">
          ${test ? `<section class="panel wide pending">
            <h3>Testphase: ${TEST_LEGS} Legs ohne Gegner ${info(TEST_INFO, 'Testphase')}</h3>
            <div class="actions"><button class="primary" data-act="test">${this.openMatch ? 'Weiterspielen' : 'Testphase starten'}</button></div>
          </section>` : ''}
          ${this.progressSection(tested)}
          <section class="panel wide"><details open><summary><h3>Trainingsspiele ${info(`„Average“ und „Doppelquote“ fließen in deine Werte ein, „nur Protokoll“ nicht. Doppelübungen zählen nur für die Doppelquote, nie für den Average.`, 'Trainingsspiele')}</h3></summary>
            ${this.drillCatalog(test)}
          </details></section>
          <section class="panel wide"><details><summary><h3>Trainingsmatch gegen einen Gegner</h3></summary>
            <div class="slots">
              <label>Gegner<select id="opp">${this.opponents.map((o) => `<option value="${o.id}">${esc(o.name)} · ${esc(o.tier)}</option>`).join('')}</select></label>
              <label>Format<select id="fmt"><option value="legs3">Erster auf 3 Legs</option><option value="legs5" selected>Erster auf 5 Legs</option><option value="sets2">2 Gewinnsätze</option></select></label>
              <div class="actions" style="align-self:end"><button class="primary" data-act="play" ${test ? 'disabled' : ''}>Match starten</button></div>
            </div>
          </details></section>
          <section class="panel wide"><details><summary><h3>Von Hand eintragen ${info(`Zum Beispiel aus einer Trainings-App oder einem Zettel. Punkte gesamt = alle Punkte, die du in diesen Darts erzielt hast (Average = Punkte ÷ Darts × 3). Für die Doppelquote zählen nur Darts, die auf ein Doppel gingen.`, 'Von Hand eintragen')}</h3></summary>
            <div class="logform">
              <label>Darts geworfen<input id="l-darts" type="number" min="3" inputmode="numeric" placeholder="z. B. 300"></label>
              <label>Punkte gesamt<input id="l-points" type="number" min="0" inputmode="numeric" placeholder="z. B. 5100"></label>
              <label>Doppelversuche<input id="l-tries" type="number" min="0" inputmode="numeric" placeholder="optional"></label>
              <label>Doppeltreffer<input id="l-hits" type="number" min="0" inputmode="numeric" placeholder="optional"></label>
              <label>180er<input id="l-180" type="number" min="0" inputmode="numeric" placeholder="optional"></label>
            </div>
            ${this.notice ? `<p class="bad small">${esc(this.notice)}</p>` : ''}
            <div class="actions"><button class="primary" data-act="log-save">Einheit speichern</button></div>
            <ul class="log">${hist || '<li class="muted">Noch keine Sitzung. Matches gegen die Welt zählen automatisch mit.</li>'}</ul>
          </details></section>
        </div>
      </main>`;
  }

  /** Segmentwahl für den Zeitraum (Fortschritt). */
  rangeControl() {
    return `<div class="seg" role="tablist">${RANGES.map((r) => `<button role="tab" aria-selected="${this.range === r.id}" class="${this.range === r.id ? 'on' : ''}" data-act="range-${r.id}">${r.label}</button>`).join('')}</div>`;
  }

  /** Fortschritt wie in Apple Health: eine Karte je Kennzahl mit Wert, Veränderung und Verlauf; Antippen öffnet die Detailseite. */
  progressSection(tested) {
    const cards = METRIC_ORDER.map((id) => {
      const g = progress(this.c, id, this.range);
      const m = g.metric;
      const has = g.value !== null;
      const delta = g.delta === null ? (has ? 'Kein Vergleich' : 'Noch keine Daten') : `${g.delta >= 0 ? '▲' : '▼'} ${formatMetric({ digits: m.digits }, Math.abs(g.delta))}${m.unit === '%' ? ' Pkt.' : ''} zum Zeitraum davor`;
      return `<button class="mcard m-${id}" data-act="metric-${id}">
        <span class="mtop"><span class="mname"><i></i>${m.label}</span><span class="mwhen">${RANGES.find((r) => r.id === this.range).label} ›</span></span>
        <span class="mmid"><span class="mval"><b>${formatMetric(m, g.value)}</b>${has && m.unit ? `<small>${m.unit}</small>` : ''}</span>${spark(g.points, m.kind)}</span>
        <span class="mdelta ${g.delta !== null ? (g.delta >= 0 ? 'up' : 'down') : ''}">${delta}</span>
      </button>`;
    }).join('');
    return `<section class="prog"><div class="sec"><h2>Fortschritt</h2></div>${this.rangeControl()}<div class="mcards">${cards}</div></section>`;
  }

  /** Detailseite einer Kennzahl: großer Wert, Verlauf, Kennzahlen des Zeitraums. */
  renderMetric() {
    const id = this.metric;
    const g = progress(this.c, id, this.range);
    const m = g.metric;
    const e = estimate(this.c.real, this.c.week);
    const fm = (v) => formatMetric(m, v);
    const texts = {
      avg: `Durchschnitt aller Sitzungen mit Punkten (Matches, Übungen, Protokoll): Punkte ÷ Darts × 3. Übungen nur für Doppel oder nur zum Protokoll zählen nicht. Daraus schätzt die App deinen Scoring-Wert fürs Spiel: neuere Würfe zählen mehr, ein halbes Jahr alte Daten nur noch halb (Datenbasis ${e.rawDarts} Darts aus ${e.sessions} ${e.sessions === 1 ? 'Sitzung' : 'Sitzungen'}).`,
      dbl: `Treffer je Doppelversuch, auch aus Doppelübungen. Mit wenigen Versuchen schwankt der Wert stark (aktuell ${e.rawTries} Versuche insgesamt).`,
      f9: 'Mittel der ersten drei Aufnahmen (neun Darts) jedes Legs aus deinen Matches. Gibt es erst für Matches ab dieser Version.',
      c180: 'Summe aller 180er in Matches und protokollierten Einheiten im Zeitraum.',
      darts: 'Alle geworfenen Darts aus Matches, Übungen und protokollierten Einheiten im Zeitraum.',
    };
    const rows = [
      ['Einträge', g.n],
      ...(m.kind === 'line' ? [['Bester Wochenwert', fm(g.best) + (m.unit ? ' ' + m.unit : '')], ['Ø der Wochenwerte', fm(g.avgOfPoints) + (m.unit ? ' ' + m.unit : '')], ['Zeitraum davor', g.prev === null ? '–' : fm(g.prev) + (m.unit ? ' ' + m.unit : '')]] : [['Stärkste Woche', fm(g.best)], ['Wochen mit Daten', g.weeks]]),
    ].map(([l, v]) => `<li><span>${l}</span><b>${v}</b></li>`).join('');
    const delta = g.delta === null ? '' : `<span class="mdelta ${g.delta >= 0 ? 'up' : 'down'}">${g.delta >= 0 ? '▲' : '▼'} ${fm(Math.abs(g.delta))}${m.unit === '%' ? ' Pkt.' : ''} zum Zeitraum davor</span>`;
    this.root.innerHTML = `
      <main class="career metric m-${id}">
        <header class="chead"><button class="quiet" data-act="metric-back">‹ Training</button><div class="actions">${this.tabs()}</div></header>
        <h1 class="mhero"><i></i>${m.label} ${info(texts[id], m.label)}</h1>
        ${this.rangeControl()}
        <div class="bigval"><b>${fm(g.value)}</b>${g.value !== null && m.unit ? `<small>${m.unit}</small>` : ''}<span class="muted">${rangeName(this.range)}</span></div>
        ${delta}
        ${trend(g.points, m, `${m.label}, ${rangeName(this.range)}`)}
        <ul class="facts">${rows}</ul>
      </main>`;
  }

  drillCatalog(test) {
    const label = { avg: 'Average', doubles: 'Doppelquote', none: 'nur Protokoll' };
    const groups = [...new Set(CATALOG.map((c) => c.group))];
    return groups.map((g, gi) => `<details ${gi === 1 ? 'open' : ''}><summary class="small"><b>${esc(g)}</b></summary><div class="drillgrid">${CATALOG.filter((c) => c.group === g).map((c) => `<button data-act="drill" data-key="${c.key}" ${test ? 'disabled' : ''}>${esc(c.label)}<span class="muted small">${label[measureOf(c)]}</span></button>`).join('')}</div></details>`).join('');
  }

  exhibitionPanel(blocked) {
    const fin = finOf(this.c);
    const list = (fin.exhib ?? []).map((o) => `<li><b>${esc(o.oppName)}</b> <span class="muted small">(Weltrang ${o.oppRank}) · Erster auf 3 Legs · gültig bis ${weekTag(o.until - 1)}</span><br><span class="small">Antrittsgeld ${eur(o.fee)}, Siegprämie ${eur(o.bonus)}, Reise ${eur(o.travel)}</span>
      <span class="acts"><button class="primary" data-act="exhib" data-id="${o.id}" ${blocked || !canAffordExhibition(fin, o) ? 'disabled' : ''}>Annehmen und spielen</button></span></li>`).join('');
    return `<section class="panel wide"><h3>Exhibitions (Einladungen) ${info(`Schaukämpfe gegen bekannte Spieler: Antrittsgeld bekommst du auch bei einer Niederlage. Sie zählen nicht für die Rangliste, wohl aber für deine Werte und deinen Ruf. Beträge sind Modellwerte. Je höher dein Ruf, desto häufiger und besser bezahlt. Neue Einladungen kommen beim Wochenabschluss.`, 'Exhibitions')}</h3>
      <ul class="log">${list || '<li class="muted">Keine Einladung.</li>'}</ul>
      </section>`;
  }

  prizePanel() {
    const items = PRIORITY.map((id) => EVENTS[id]).map((ev) => `<details><summary><b>${esc(ev.name)}</b> <span class="muted small">${TIER_NAMES[ev.tier]}${ev.ranking === false ? ' · zählt nicht für die Rangliste' : ''}</span></summary>
      <table class="stats"><tbody>${prizeTable(ev).map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${eur(r.amount)}</td></tr>`).join('')}</tbody></table></details>`).join('');
    return `<section class="panel wide"><h3>Preisgelder ${info(`Die Werte folgen den echten PDC-Preisgeldern (Welt: 2026/27, Players Championship 2026, European Tour, European Championship, Players Championship Finals und World Masters 2026, Grand Slam, Matchplay, Grand Prix und Premier League 2025, Challenge Tour 2026). Bei UK Open und European Open sind nur Fonds bzw. Spitzenpreise belegt, der Rest ist geschätzt. Die Preisgelder der Rangliste (Order of Merit) werden über 24 Monate gezählt.`, 'Preisgelder')}</h3>${items}
      </section>`;
  }

  handleClick(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act || this._swiped) return; // der Klick nach einem Wischen zählt nicht
    if (act === 'menu') this.onExit();
    else if (act === 'week') this.closeWeek(1);
    else if (act === 'weeks4') this.closeWeek(4);
    else if (act === 'liga-play') this.onPlayLiga(this.c);
    else if (act === 'liga-join') this.ligaJoin();
    else if (act === 'liga-leave') this.ligaLeave();
    else if (act.startsWith('ldiv-')) { this.ldiv = Number(act.slice(5)); this.render(); }
    else if (act.startsWith('period-')) { this.period = act.slice(7); this.render(); }
    else if (act.startsWith('kind-')) { this.kind = act.slice(5); this.render(); }
    else if (act.startsWith('wtab-')) { this.wtab = act.slice(5); this.render(); }
    else if (act.startsWith('wsort-')) { this.wsort = act.slice(6); this.render(); }
    else if (act === 'player') { this.profileId = e.target.closest('[data-act]').dataset.id; this.wtab = 'players'; this.render(); window.scrollTo(0, 0); }
    else if (act === 'wev') { this.wev = e.target.closest('[data-act]').dataset.ev; this.render(); }
    else if (act === 'cal-prev' || act === 'cal-next') this.calStep(act === 'cal-next' ? 1 : -1);
    else if (act === 'cal-today') { this.calMonth = null; this.calSel = null; this.calRefresh(0); }
    else if (act === 'calweek') { this.calSel = Number(e.target.closest('[data-act]').dataset.week); this.calRefresh(0); }
    else if (act.startsWith('range-')) { this.range = act.slice(6); this.render(); }
    else if (act.startsWith('metric-')) { this.metric = act.slice(7) === 'back' ? null : act.slice(7); this.render(); window.scrollTo(0, 0); }
    else if (act.startsWith('tab-')) this.go(act.slice(4));
    else if (act === 'resume') this.onResume();
    else if (act === 'resume-drill') this.onResumeDrill();
    else if (act === 'job') this.finAct((f) => setJob(f, !f.job));
    else if (act === 'offer-ok') this.finAct((f) => acceptOffer(f, Number(e.target.closest('[data-act]').dataset.id), this.world?.week ?? this.c.week));
    else if (act === 'offer-no') this.finAct((f) => declineOffer(f, Number(e.target.closest('[data-act]').dataset.id)));
    else if (act === 'enter') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), e.target.closest('[data-act]').dataset.ev); this.render(); }
    else if (act === 'leave') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), e.target.closest('[data-act]').dataset.ev, false); this.render(); }
    else if (act === 'log-save') this.saveLog();
    else if (act === 'test') this.onTest(this.c);
    else if (act === 'snd') { const { k } = e.target.closest('[data-act]').dataset; setSoundPref(k, !soundPrefs()[k]); this.render(); }
    else if (act === 'short') { this.c = { ...this.c, real: { ...this.c.real, short: !this.c.real.short } }; this.persist(); this.render(); }
    else if (act.startsWith('scale-')) {
      const sc = this.c.scale ?? (this.world ? makeScale(this.world, this.c.player.ratings) : null);
      if (sc) { this.c = { ...this.c, scale: { ...sc, id: act.slice(6) } }; this.persist(); this.render(); }
    }
    else if (act === 'real-pros') this.onRealPros();
    else if (act === 'world-play') this.onPlayWorld(this.c);
    else if (act.startsWith('rows-')) { this.rows = Number(act.slice(5)); this.render(); }
    else if (act === 'drill') this.onDrill(e.target.closest('[data-act]').dataset.key, this.c);
    else if (act === 'exhib') this.onExhibition(e.target.closest('[data-act]').dataset.id, this.c);
    else if (act === 'play') this.onPlay(this.root.querySelector('#opp').value, this.root.querySelector('#fmt').value, this.c);
  }

  /** Ligaspiel, das diese Woche ansteht, oder null. */
  ligaDue() { return this.pending() ? null : dueFixture(this.c.liga, this.week); }

  ligaOpp(f) { return ligaPlayer(this.c.liga.players[f.oppId], this.c); }

  /** Woche abschließen; steht noch ein Ligaspiel an, fragt die App nach: spielen oder absagen. */
  async closeWeek(n) {
    const f = this.ligaDue();
    if (f) {
      const need = DIVISIONS[this.c.liga.mine].legs;
      const a = await ask('Ligaspiel offen', `Spieltag ${f.md + 1} gegen ${this.ligaOpp(f).name} ist noch nicht gespielt.`, { ok: 'Spielen', alt: `Absagen (zählt 0:${need})` });
      if (a === 'ok') { this.onPlayLiga(this.c); return; }
      if (a !== 'alt') return;
      const r = forfeitLiga(this.c);
      this.c = r.career;
      this.onLigaSkip();
      if (this.openMatch?.liga) this.openMatch = null;
      if (r.end) toast(seasonText(r.end), r.end.move < 0 ? 'bad' : 'good');
    }
    this.advance(n);
  }

  ligaJoin() {
    if (needsTest(this.c.real)) return;
    this.c = joinLiga(this.c, this.week + (this.pending() ? 1 : 0)); // läuft gerade ein Turnierspiel, geht es nächste Woche los
    this.ldiv = null;
    this.persist();
    this.render();
    window.scrollTo(0, 0);
  }

  async ligaLeave() {
    const a = await ask('Liga verlassen?', 'Die laufende Saison verfällt. Deine Klasse und deine Bilanz bleiben, du kannst jederzeit wieder einsteigen.', { ok: 'Verlassen', danger: true });
    if (a !== 'ok') return;
    this.c = leaveLiga(this.c);
    this.onLigaSkip();
    if (this.openMatch?.liga) this.openMatch = null;
    this.persist();
    this.render();
    window.scrollTo(0, 0);
  }

  // Eine oder mehrere Wochen weiter; hält an, sobald ein Turnierspiel des Menschen oder ein Ligaspiel ansteht.
  advance(n) {
    if (this.pending() || needsTest(this.c.real)) return;
    const from = this.world?.week ?? this.c.week;
    const cash = finOf(this.c).cash;
    this.calMonth = null; this.calSel = null; // Kalender folgt der neuen Woche
    for (let i = 0; i < n; i++) {
      this.c = advanceRealWeek(this.c);
      this.persist();
      if (this.world && this.onStep) {
        const s = this.onStep(this.c);
        this.world = s.world;
        if (s.career) this.c = s.career;
        if (s.pending) break;
      }
      if (this.ligaDue()) break;
    }
    this.persist();
    const pm = this.pending();
    const net = Math.round(finOf(this.c).cash - cash);
    if (pm) toast(`${pm.tournament}: ${pm.round} gegen ${pm.opponent.name}`);
    else toast(`${this.week - from > 1 ? `Wochen ${weekNo(from)} bis ${weekNo(this.week - 1)}` : `Woche ${weekNo(from)}`} abgeschlossen: ${net >= 0 ? '+' : ''}${eur(net)}`, net >= 0 ? 'good' : 'bad');
    this.render();
    window.scrollTo(0, 0);
  }

  /** Average, mit dem ein Weltspieler in deinen Matches wirft (Weltstärke eingerechnet). */
  oppAvg(player) {
    const scale = withCurve(this.c.scale ?? makeScale(this.world, this.c.player.ratings), this.world);
    return avgFromRating(scaleRating(scale, 'scoring', player.ratings.scoring));
  }

  /** Offenes Turnierspiel des Menschen (aus der gespeicherten Welt) oder null. */
  pending() { return this.world ? pendingOf(this.world) : null; }

  tabs() {
    const cash = `<span class="cash ${finOf(this.c).cash < 0 ? 'bad' : ''}" title="Kasse">${eur(finOf(this.c).cash)}</span>`;
    const back = ['inbox', 'finanzen', 'liga'].includes(this.tab) ? '<button class="quiet" data-act="tab-dashboard">‹ Heute</button>' : '';
    return `${back}${cash}<button class="quiet" data-act="menu" aria-label="Menü">Menü</button>`;
  }

  // Posteingang: offene Sponsorenangebote, Einladungen, Vertragsmeldungen
  inboxCount() {
    const fin = finOf(this.c);
    return fin.offers.length + (fin.exhib ?? []).length;
  }

  nextAppointment() {
    if (!this.world) return { head: 'Keine Welt', lines: [] };
    const pm = this.pending();
    if (pm) return { head: `Spiel offen: ${pm.tournament}`, lines: [`${pm.round} gegen ${pm.opponent.name}`], hot: true };
    const cal = humanCalendar(this.world, 12);
    const now = this.world.week;
    const hit = cal.find((c) => c.events.some((e) => e.entered));
    if (hit) {
      const [e, e2] = enteredOf(hit.events);
      const when = hit.week === now ? 'diese Woche' : `in ${hit.week - now} Woche${hit.week - now > 1 ? 'n' : ''}`;
      return { head: e.at.title, lines: [`${dayRange(hit.week, e.at.day, e.at.days)}, ${when} · ${e2 ? `danach ${e2.at.title}` : 'angemeldet'}`, `Kosten ${eur(eventCost(e.id) + (e2 ? eventCost(e2.id) : 0))}`] };
    }
    const open = cal[0]?.events.filter((e) => e.ok) ?? [];
    return { head: 'Keine Anmeldung', lines: open.length ? [`Diese Woche möglich: ${open.map((e) => e.at.title).slice(0, 2).join(', ')}`] : ['Diese Woche kein Turnier für dich'] };
  }

  /** Einstellungen: Weltstärke (core/scale.js) und Kurzformat. */
  scalePanel(w, tested) {
    const snd = soundPrefs();
    const about = info('Beim Gegner siehst und hörst du jeden Dart einzeln. „Überspringen“ kürzt das im Match ab. Steht das iPhone auf lautlos, bleibt auch die App stumm.', 'Ton');
    const sound = `${[['on', 'Ton'], ...SOUND_OPTIONS].map(([k, l]) => `<label class="set toggle"><span class="rl"><b>${l}${k === 'on' ? ` ${about}` : ''}</b></span><input type="checkbox" data-act="snd" data-k="${k}" ${snd[k] ? 'checked' : ''}></label>`).join('')}`;
    if (!tested || !w) return `<section class="settings"><div class="sec"><h2>Einstellungen</h2></div>${sound}</section>`;
    const sc = this.c.scale ?? makeScale(w, this.c.player.ratings);
    const sum = scaleSummary(w, sc);
    const seg = Object.values(SCALES).map((x) => `<button role="tab" aria-selected="${sc.id === x.id}" class="${sc.id === x.id ? 'on' : ''}" data-act="scale-${x.id}">${x.name}</button>`).join('');
    return `<section class="settings"><div class="sec"><h2>Einstellungen</h2></div>
      <div class="set"><span class="rl"><b>Weltstärke ${info(`${SCALES[sc.id]?.text ?? ''} In deinen Matches spielen die Gegner so: Weltspitze Ø ${fmt1(sum.top)}, Feldmitte Ø ${fmt1(sum.median)}, Feldrand Ø ${fmt1(sum.low)}${sc.id === 'echt' ? '' : ` (ohne Anpassung: Weltspitze Ø ${fmt1(sum.realTop)})`}. Die Welt selbst, Rangliste und Preisgelder bleiben unverändert; verbesserst du dich, rückst du nach oben.`, 'Weltstärke')}</b><small>Weltspitze Ø ${fmt1(sum.top)}</small></span></div>
      <div class="seg wide" role="tablist">${seg}</div>
      <label class="set toggle"><span class="rl"><b>Kurzformat ${info('Legs und Sätze werden halbiert, damit ein Turnierabend machbar bleibt. Die Gegner spielen im Turnierbaum weiter das volle Format.', 'Kurzformat')}</b></span><input type="checkbox" data-act="short" ${this.c.real.short ? 'checked' : ''}></label>
      ${sound}
    </section>`;
  }

  renderDashboard() {
    const p = this.p;
    const real = this.c.real;
    const fin = finOf(this.c);
    const e = estimate(real, this.c.week);
    const test = needsTest(real);
    const pm = this.pending();
    const w = this.world;
    const table = w ? rankTable(w.players, w.ledger, w.week, w.cards) : [];
    const me = table.find((r) => r.id === HUMAN_ID);
    const rec = recordsOf(this.c.matches ?? []);
    const agg = aggregate(select(this.c.matches ?? [], { week: this.c.week, period: 'all' }));
    const appt = this.nextAppointment();
    const inbox = this.inboxCount();
    const form = (this.c.matches ?? []).slice(-6).map((m) => `<span class="res ${m.won ? 'w' : 'l'}" title="${m.won ? 'Sieg' : 'Niederlage'}">${m.won ? 'S' : 'N'}</span>`).join('');
    const lastSess = [...real.sessions].reverse().find((x) => x.kind === 'drill' || x.kind === 'practice');
    let hero;
    if (test) hero = `<section class="hero ink"><span class="eyebrow">Zum Start</span><h2>Testphase</h2><p>${TEST_LEGS} Legs ohne Gegner ${info(TEST_INFO, 'Testphase')}${this.openMatch ? `<br>${esc(this.openMatch.sub)}` : ''}</p><button class="cta" data-act="test">${this.openMatch ? 'Weiterspielen' : 'Testphase starten'}</button></section>`;
    else if (pm) hero = `<section class="hero red"><span class="eyebrow">Spiel offen · ${esc(pm.tournament)}</span><h2>${esc(pm.round)}</h2><p>gegen <b>${esc(pm.opponent.name)}</b>, Ø ${Math.round(this.oppAvg(pm.opponent))}${this.openMatch?.world ? ` · steht ${esc(this.openMatch.sub)}` : ''} ${info('Die Turnierwoche läuft erst weiter, wenn dein Spiel entschieden ist. Wirf es am Board und trage die Darts ein.', 'Turnierspiel')}</p><button class="cta" data-act="world-play">${this.openMatch?.world ? 'Weiterspielen' : 'Spielen'}</button></section>`;
    else if (this.ligaDue()) hero = `${this.ligaHero(this.ligaDue())}<div class="ctas dashctas one"><button class="cta ghost" data-act="week">Woche abschließen</button></div>`;
    else hero = `<div class="ctas dashctas"><button class="cta" data-act="week">Woche abschließen</button><button class="cta ghost" data-act="weeks4">4 Wochen</button></div>`;
    // Angefangenes Match oder Übung (das Turnierspiel und die Testphase stehen schon oben)
    const resume = [
      this.openMatch && !this.openMatch.world && !(this.openMatch.liga && this.ligaDue()) && !test ? ['resume', this.openMatch] : null,
      this.openDrill ? ['resume-drill', this.openDrill] : null,
      w && !w.real && !w.session && !test ? ['real-pros', { title: 'Echte Profis sind da', sub: 'Littler, Humphries, van Gerwen … statt erfundener Gegner' }] : null,
    ].filter(Boolean).map(([act, o]) => `<button class="resume" data-act="${act}"><i class="play" aria-hidden="true"></i><span class="rl"><b>${esc(o.title)}</b><small>${esc(o.sub)}</small></span><span class="go">${act === 'real-pros' ? 'Ansehen' : 'Weiter'}</span></button>`).join('');
    const tile = (tab, title, body, { cls = '', badge = '' } = {}) => `<button class="dtile k-${tab} ${cls}" data-act="tab-${tab}"><span class="dt"><span class="ico">${svgIcon(tab)}</span>${title}${badge ? ` <span class="count">${badge}</span>` : ''}</span>${body}<i class="chev" aria-hidden="true"></i></button>`;
    // Kalender-Kachel: nächster Termin plus die kommenden Wochen
    const strip = w ? humanCalendar(w, 4).map((c) => {
      const ent = c.events.find((x) => x.entered);
      const top = mainEvent(c.events);
      return `<span class="wk4 ${ent ? 'in' : ''} ${c.week === w.week ? 'now' : ''}"><small>W${weekNo(c.week)}${c.week === w.week ? ' · jetzt' : ''}</small><b>${top ? esc(top.at.short) : '–'}</b></span>`;
    }).join('') : '';
    const inboxItems = [...fin.offers.map((o) => `Sponsor: ${o.name}`), ...(fin.exhib ?? []).map((o) => `Exhibition gegen ${o.oppName}`)];
    const nameOf = (id) => w?.players.find((x) => x.id === id)?.name ?? '?';
    const top3 = table.slice(0, 3).map((r) => `<span class="small"><span class="muted">${r.rank}.</span> ${esc(nameOf(r.id))} <span class="muted">${eur(r.money)}</span></span>`).join('');
    this.root.innerHTML = `
      <main class="career dash">
        <header class="mast">
          <div class="mast-top"><span class="eyebrow">Saison ${seasonOf(this.week)} · ${esc(p.name)}, ${Math.floor(p.age)}</span><div class="actions">${this.tabs()}</div></div>
          <div class="mast-row"><h1 class="weeknum"><small>Woche</small>${weekNo(this.week)}</h1><span class="mdate">${esc(weekRange(this.week))}</span></div>
        </header>
        ${hero}${resume}
        <section class="dgrid">
          ${tile('kalender', 'Kalender', `<b class="dv ${appt.hot ? 'hot' : ''}">${esc(appt.head)}</b>${appt.lines.slice(0, 1).map((l) => `<span class="muted small">${esc(l)}</span>`).join('')}<div class="strip">${strip}</div>`, { cls: `wide ${appt.hot ? 'hot' : ''}` })}
          ${tile('liga', LIGA_NAME, this.ligaTile(), { cls: 'wide' })}
          ${tile('inbox', 'Posteingang', `<b class="dv">${inbox ? `${inbox} neu` : 'Leer'}</b>${inboxItems.slice(0, 2).map((l) => `<span class="small">${esc(l)}</span>`).join('') || '<span class="muted small">Keine Angebote</span>'}`, { badge: inbox || '' })}
          ${tile('historie', 'Karriere', rec.played ? `<b class="dv">${rec.won}–${rec.lost}</b><span class="small">Ø ${agg.avg ? fmt1(agg.avg) : '–'} · ${agg.c180}× 180</span>${form ? `<span class="form">${form}</span>` : ''}` : '<b class="dv">–</b><span class="muted small">Noch keine Matches</span>')}
          ${tile('training', 'Training', `<b class="dv">${e.known ? `Ø ${fmt1(e.avg)}` : '–'}</b><span class="small">${e.known ? `Doppel ${Math.round(e.dbl * 100)} %` : 'Testphase offen'}</span><span class="muted small">${lastSess ? `zuletzt ${esc(lastSess.name ?? 'Training')}` : `${real.sessions.length} ${real.sessions.length === 1 ? "Sitzung" : "Sitzungen"}`}</span>`)}
          ${tile('finanzen', 'Finanzen', `<b class="dv ${fin.cash < 0 ? 'bad' : ''}">${eur(fin.cash)}</b><span class="small">${fin.last ? `Letzte Woche ${fin.last.net >= 0 ? '+' : '−'}${eur(Math.abs(fin.last.net))}` : 'Noch keine Abrechnung'}</span><span class="muted small">${fin.sponsors.length}/${MAX_SPONSORS} Sponsoren</span>`)}
          ${tile('welt', 'Welt', me ? `<b class="dv">Platz ${me.rank}</b><span class="small ${me.tourCard ? 'up' : 'muted'}">${me.tourCard ? 'Tourkarte' : 'Keine Tourkarte'}</span>${top3}` : '<span class="muted small">Keine Welt</span>', { cls: 'wide' })}
        </section>
        ${this.scalePanel(w, e.known)}
      </main>`;
  }

  /** Karte für das anstehende Ligaspiel (Heute und Liga-Seite). */
  ligaHero(f) {
    const opp = this.ligaOpp(f);
    const open = this.openMatch?.liga;
    return `<section class="hero liga"><span class="eyebrow">${DIVISIONS[this.c.liga.mine].name} · Spieltag ${f.md + 1}</span><h2>${f.home ? 'Heimspiel' : 'Auswärts'}</h2><p>${f.home ? '' : `${esc(opp.pub)} · `}gegen <b>${esc(opp.name)}</b>, Ø ${Math.round(avgFromRating(opp.ratings.scoring))}${open ? ` · steht ${esc(this.openMatch.sub)}` : ''}</p><button class="cta" data-act="liga-play">${open ? 'Weiterspielen' : 'Spielen'}</button></section>`;
  }

  /** Kurzzeile zum nächsten Ligaspiel. */
  ligaNext() {
    const f = nextFixture(this.c.liga);
    if (!f) return '';
    const when = f.week <= this.week ? 'diese Woche' : `Woche ${weekNo(f.week)}`;
    return `${f.md === 0 && f.week > this.week + 1 ? 'Neue Saison, ' : ''}${when}: ${f.home ? 'daheim' : 'auswärts'} gegen ${nameOf(this.c.liga, f.oppId)}`;
  }

  ligaTile() {
    const l = this.c.liga;
    if (!active(l)) return `<b class="dv">${l ? 'Pause' : 'Mitspielen'}</b><span class="muted small">${l ? DIVISIONS[l.mine].name : 'Von der Kneipenliga bis zur Bundesliga'}</span>`;
    const n = played(l);
    const me = tableOf(l).find((r) => r.id === HUMAN_ID);
    return `<b class="dv">${n ? `Platz ${me.rank}` : DIVISIONS[l.mine].name}</b><span class="small">${n ? `${DIVISIONS[l.mine].name} · ` : ''}${n} von ${OFFSETS.length} Spieltagen</span><span class="muted small">${esc(this.ligaNext())}</span>`;
  }

  /** Pub-Liga: nächstes Spiel, Tabelle (alle Klassen), dein Spielplan, Bilanz. */
  renderLiga() {
    const l = this.c.liga;
    const on = active(l);
    const head = `<header class="chead"><div><h1>${LIGA_NAME} ${info(LIGA_INFO, LIGA_NAME)}</h1><span class="muted">${l ? `${DIVISIONS[l.mine].name} · Saison ${l.season}` : 'Kneipenliga bis Bundesliga'}</span></div><div class="actions">${this.tabs()}</div></header>`;
    const hist = (l?.history ?? []).slice().reverse().map((h) => `<li><span class="muted">Saison ${h.season}</span> <b class="${h.move > 0 || h.rank === 1 ? 'up' : h.move < 0 ? 'bad' : ''}">${esc(seasonText(h))}</b></li>`).join('');
    const bilanz = hist ? `<section class="panel wide"><h3>Bilanz</h3><ul class="log">${hist}</ul></section>` : '';
    if (!on) {
      const test = needsTest(this.c.real);
      this.root.innerHTML = `<main class="career">${head}
        <section class="hero liga"><span class="eyebrow">${l ? 'Pause' : 'Neben den Turnieren'}</span><h2>${DIVISIONS[l?.mine ?? 0].name}</h2><p>${test ? 'Erst nach der Testphase' : '8 Spieler, 14 Spieltage, 2 steigen auf'}</p><button class="cta" data-act="liga-join" ${test ? 'disabled' : ''}>${l ? 'Wieder einsteigen' : 'Mitspielen'}</button></section>
        <div class="cgrid">${bilanz}</div></main>`;
      return;
    }
    const div = this.ldiv ?? l.mine;
    const d = DIVISIONS[div];
    const due = this.ligaDue();
    const table = (list) => `<div class="tablewrap"><table class="stats ltab"><thead><tr><th>#</th><th>Name</th><th>S–N</th><th>Legs</th><th class="num">Pkt.</th></tr></thead><tbody>${list.map((r) => `<tr class="${r.id === HUMAN_ID ? 'me' : ''}"><td class="z ${r.zone}">${r.rank}</td><td>${esc(r.name ?? nameOf(l, r.id, this.p.name))}</td><td>${r.w}–${r.l}</td><td>${r.lf}:${r.la}</td><td class="num"><b>${r.pts}</b></td></tr>`).join('')}</tbody></table></div>`;
    const last = l.last ? `<section class="panel wide"><details ${played(l) ? '' : 'open'}><summary><h3>Abschlusstabelle ${DIVISIONS[l.last.div].name}, Saison ${l.last.season}</h3></summary>${table(l.last.table)}</details></section>` : '';
    const short = ['Kneipe', 'Kreis', 'Bezirk', 'Land', 'Bund'];
    const seg = DIVISIONS.map((x, i) => `<button role="tab" aria-selected="${i === div}" class="${i === div ? 'on' : ''}" data-act="ldiv-${i}">${short[i]}</button>`).join('');
    const plan = fixtures(l).map((f) => `<tr class="${due?.md === f.md ? 'me' : ''}"><td>${weekNo(f.week)}</td><td>${esc(nameOf(l, f.oppId))}</td><td class="muted">${f.home ? 'Heim' : 'Ausw.'}</td><td class="num">${f.res ? `<b class="${f.res[0] > f.res[1] ? 'up' : 'bad'}">${f.res[0]}:${f.res[1]}</b>` : '–'}</td></tr>`).join('');
    this.root.innerHTML = `<main class="career">${head}
      ${due ? this.ligaHero(due) : `<p class="ligan">${esc(this.ligaNext())}</p>`}
      <div class="cgrid">
        <section class="panel wide"><h3>${d.name} ${info(`Erster auf ${d.legs} Legs. Preisgeld Platz 1 bis 3: ${d.prizes.map(eur).join(', ')} (Modellwerte). Zwei Punkte je Sieg, bei Gleichstand zählt die Legdifferenz.${div < DIVISIONS.length - 1 ? ' Grün steigt auf.' : ''}${div > 0 ? ' Rot steigt ab.' : ''}`, d.name)}</h3>
          <div class="seg" role="tablist">${seg}</div>
          ${table(tableOf(l, div))}</section>
        ${last}
        <section class="panel wide"><h3>Dein Spielplan</h3><div class="tablewrap"><table class="stats ltab"><thead><tr><th>Wo.</th><th>Gegner</th><th></th><th class="num">Legs</th></tr></thead><tbody>${plan}</tbody></table></div></section>
        ${bilanz}
        <div class="actions"><button class="ghost" data-act="liga-leave">Liga verlassen</button></div>
      </div></main>`;
  }

  renderInbox() {
    const fin = finOf(this.c);
    const blocked = !!this.pending() || needsTest(this.c.real);
    const offers = fin.offers.map((o) => `<li><b>${esc(o.name)}</b>: ${eur(o.weekly)} pro Woche, Titelprämie ${eur(o.bonus)}, Bedingung Weltrangliste ≤ ${o.maxRank}, ${o.length} Wochen <span class="muted">(Angebot bis ${weekTag(o.validUntil - 1)})</span><span class="acts"><button class="primary" data-act="offer-ok" data-id="${o.id}" ${fin.sponsors.length >= MAX_SPONSORS ? 'disabled' : ''}>Annehmen</button> <button class="ghost" data-act="offer-no" data-id="${o.id}">Ablehnen</button></span></li>`).join('');
    const ended = fin.last?.ended?.length ? `<li class="bad">Vertrag beendet: ${fin.last.ended.map((e) => `${esc(e.name)} (${esc(e.why)})`).join(', ')}</li>` : '';
    const news = [...(this.world?.news ?? [])].reverse().slice(0, 12).map((n) => `<li><span class="muted">${weekTag(n.week - 1)}</span> ${esc(n.text)}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Posteingang</h1><span class="muted">${esc(this.p.name)} · Woche ${weekNo(this.week)}</span></div><div class="actions">${this.tabs()}</div></header>
        <div class="cgrid">
          ${this.exhibitionPanel(blocked)}
          <section class="panel wide"><h3>Sponsorenangebote ${info(`Neue Angebote kommen etwa alle 8 Wochen, bessere mit höherem Ruf. Laufende Verträge (${fin.sponsors.length}/${MAX_SPONSORS}) siehst du unter Finanzen.`, 'Sponsoren')}</h3>
            ${this.notice ? `<p class="bad small">${esc(this.notice)}</p>` : ''}
            <ul class="log">${offers || '<li class="muted">Aktuell keine Angebote.</li>'}${ended}</ul>
            </section>
          <section class="panel wide"><h3>Neuigkeiten aus der Welt</h3><ul class="log">${news || '<li class="muted">Noch nichts. Meldungen zu Titeln und Karriereenden erscheinen nach dem Wochenabschluss.</li>'}</ul></section>
        </div>
      </main>`;
  }

  renderWorld() {
    const w = this.world;
    const p = this.p;
    const table = rankTable(w.players, w.ledger, w.week, w.cards);
    const byId = new Map(w.players.map((x) => [x.id, x]));
    const country = countryName;
    const subs = [['oom', 'Order of Merit'], ['winner', 'Turniersieger'], ['players', 'Spieler'], ['records', 'Rekorde und Jahre']];
    const nav = subs.map(([id, l]) => `<button class="${this.wtab === id ? 'primary' : ''}" data-act="wtab-${id}">${l}</button>`).join('');
    const nameLink = (id, name) => (byId.has(id) ? `<button class="link" data-act="player" data-id="${id}">${esc(name)}</button>` : esc(name));
    const titles = titleTable(w, 9999);
    const titlesOf = new Map(titles.map((t) => [t.id, t]));
    let body = '';

    if (this.wtab === 'oom') {
      const me = overall(p.ratings);
      const others = w.players.filter((x) => !x.human);
      const sRank = strengthRank(others, p.ratings);
      const cutoff = others.map((x) => overall(x.ratings)).sort((a, b) => b - a)[TOUR_CARDS - 1];
      const rows = table.slice(0, this.rows).map((r) => {
        const x = byId.get(r.id);
        return `<tr class="${x.human ? 'me' : r.tourCard ? '' : 'muted'}"><td>${r.rank}</td><td>${nameLink(x.id, x.name)}</td><td>${esc(country(x.country))}</td><td>${Math.floor(x.age)}</td><td>${Math.round(overall(x.ratings))}</td><td class="num">${eur(r.money)}</td></tr>`;
      }).join('');
      const race = seasonRace(w, 15).map((r) => `<tr class="${r.id === HUMAN_ID ? 'me' : ''}"><td>${r.rank}</td><td>${nameLink(r.id, r.name)}</td><td class="num">${eur(r.money)}</td></tr>`).join('');
      body = `
        <section class="panel wide"><h3>Dein Stand</h3>
          <p>${esc(p.name)}: Stärke <b>${fmt1(me)}</b> · Stärke-Rang <b>${sRank}</b> von ${others.length + 1} · Tourkarten-Grenze (Platz ${TOUR_CARDS} nach Stärke): ${fmt1(cutoff)}${me >= cutoff ? ' <span class="up">→ stark genug für eine Tourkarte</span>' : ''}</p>
          ${this.standing(table)}
        </section>
        <section class="panel wide"><h3>Order of Merit (24 Monate) ${info(`Graue Zeilen haben keine Tourkarte (${RANK_CARDS} Plätze über das Preisgeld, bis zu 64 weitere über die Q-School). Die Premier League zählt nicht.`, 'Order of Merit')}</h3>
          <div class="tablewrap"><table class="stats ranking"><thead><tr><th>#</th><th>Name</th><th>Land</th><th>Alter</th><th>Stärke</th><th>Preisgeld</th></tr></thead><tbody>${rows}</tbody></table></div>
          <div class="actions"><button data-act="rows-40" ${this.rows === 40 ? 'disabled' : ''}>Top 40</button><button data-act="rows-128" ${this.rows === 128 ? 'disabled' : ''}>Tourkarten (128)</button><button data-act="rows-9999" ${this.rows === 9999 ? 'disabled' : ''}>Alle</button></div>
        </section>
        <section class="panel wide"><h3>Rennen der Saison ${yearOf(w.week)} (Preisgeld seit Jahresbeginn)</h3>
          <div class="tablewrap"><table class="stats"><thead><tr><th>#</th><th>Name</th><th>Preisgeld</th></tr></thead><tbody>${race || '<tr><td colspan="3" class="muted">Noch kein Preisgeld in dieser Saison.</td></tr>'}</tbody></table></div></section>`;
    } else if (this.wtab === 'winner') {
      const evs = winnerEvents(w);
      const sel = evs.find((e) => e.id === this.wev) ?? evs[0];
      const list = winnersOf(w, sel.id, 80);
      const chips = evs.map((e) => `<button class="${e.id === sel.id ? 'primary' : ''}" data-act="wev" data-ev="${e.id}">${esc(e.name)}</button>`).join('');
      const counts = new Map();
      for (const x of (w.winners ?? []).filter((x) => x.e === sel.id)) counts.set(x.id, { name: x.n, n: (counts.get(x.id)?.n ?? 0) + 1 });
      const most = [...counts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
      body = `
        <section class="panel wide"><h3>Turniersieger über die Jahre ${info(`Die Aufzeichnung der Sieger beginnt mit dieser Version; Turniere ab Profi-Stufe (Players Championship und höher) werden festgehalten. Amateur Open, Challenge Tour und Q-School nicht.`, 'Turniersieger')}</h3>
          <div class="chips">${chips}</div>
          <div class="tablewrap"><table class="stats"><thead><tr><th>Jahr</th><th>Woche</th><th>Sieger</th></tr></thead><tbody>${list.map((x) => `<tr class="${x.id === HUMAN_ID ? 'me' : ''}"><td>${x.year}</td><td>${weekNo(x.week)}</td><td>${nameLink(x.id, x.name)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Noch keine Austragung seit Beginn der Aufzeichnung.</td></tr>'}</tbody></table></div>
          ${most.length ? `<p class="small"><b>Meiste Siege:</b> ${most.map(([id, v]) => `${nameLink(id, v.name)} (${v.n})`).join(', ')}</p>` : ''}
          </section>`;
    } else if (this.wtab === 'players') {
      const sorts = { rank: 'Rang', ovr: 'Stärke', age: 'Alter', titles: 'Titel', ...(w.real ? { avg: 'Average' } : {}) };
      const key = { rank: (r) => r.rank, ovr: (r) => -overall(byId.get(r.id).ratings), age: (r) => byId.get(r.id).age, titles: (r) => -(titlesOf.get(r.id)?.titles ?? 0), avg: (r) => -(byId.get(r.id).pro?.n >= 5 ? byId.get(r.id).pro.avg : 0) }[this.wsort];
      const sorted = [...table].sort((a, b) => key(a) - key(b) || a.rank - b.rank).slice(0, 50);
      const rows = sorted.map((r) => {
        const x = byId.get(r.id);
        return `<tr class="${x.human ? 'me' : ''}"><td>${r.rank}</td><td>${nameLink(x.id, x.name)}</td>${w.real ? `<td>${x.pro?.avg ? fmt1(x.pro.avg) : '–'}</td>` : ''}<td>${esc(country(x.country))}</td><td>${Math.floor(x.age)}</td><td>${Math.round(overall(x.ratings))}</td><td>${titlesOf.get(x.id)?.titles ?? 0}</td><td class="num">${eur(r.money)}</td></tr>`;
      }).join('');
      const pr = this.profileId ? profile(w, this.profileId) : null;
      const hh = pr ? headToHead(this.c.matches ?? []).find((e) => e.id === pr.player.id) : null;
      const prof = pr ? `<section class="panel wide"><h3>${esc(pr.player.name)}</h3>
        <p>${esc(country(pr.player.country))} · ${Math.floor(pr.player.age)} Jahre · Weltrang <b>${pr.rank}</b>${pr.tourCard ? ' · Tourkarte' : ''} · Stärke ${fmt1(pr.ovr)}</p>
        ${this.realFacts(pr.player)}
        <p class="small">Preisgeld 24 Monate ${eur(pr.money)} · Karrieregewinn seit Aufzeichnung ${eur(pr.earn)} · Titel ${pr.titles} (davon Majors ${pr.majors})</p>
        <p class="small muted">${Object.entries(pr.byEvent).map(([e, n]) => `${esc(EVENTS[e]?.name ?? e)} ${n}×`).join(' · ') || 'noch keine Titel'}</p>
        ${hh ? `<p class="small"><b>Du gegen ${esc(pr.player.name)}:</b> ${hh.won}–${hh.lost}, Legs ${hh.legsFor}:${hh.legsAgainst}</p>` : pr.player.human ? '' : '<p class="muted small">Noch nicht gegeneinander gespielt.</p>'}</section>` : '';
      body = `${prof}${w.real ? '' : `<section class="panel wide"><h3>Echte Profis ${info(REAL_TEXT, 'Echte Profis')}</h3><p class="small">In dieser Welt spielen noch erfundene Spieler.</p><div class="actions"><button class="primary" data-act="real-pros">Echte Profis einsetzen</button></div></section>`}
        <section class="panel wide"><h3>Spieler ${info(`Die ersten 50 nach der gewählten Sortierung. Namen anklicken für das Profil. Stärke = Gesamtwert (0–100) aus Scoring, Doppel, Konstanz, Mental. Von den KI-Spielern gibt es keine gespielten Averages, weil ihre Spiele ergebnisbasiert gerechnet werden.${w.real ? ' Ø 2026 ist der echte Average der Saison 2026: das Mittel der Match-Averages aus den Turniertabellen (Quelle Wikipedia), nicht der offizielle Saisonwert. Die Sortierung nach Average zählt ab 5 Matches.' : ''}`, 'Spieler')}</h3>
          <div class="chips">${Object.entries(sorts).map(([id, l]) => `<button class="${this.wsort === id ? 'primary' : ''}" data-act="wsort-${id}">Nach ${l}</button>`).join('')}</div>
          <div class="tablewrap"><table class="stats"><thead><tr><th>#</th><th>Name</th>${w.real ? '<th>Ø 2026</th>' : ''}<th>Land</th><th>Alter</th><th>Stärke</th><th>Titel</th><th>Preisgeld 24 M.</th></tr></thead><tbody>${rows}</tbody></table></div>
          </section>`;
    } else {
      const fs = fieldStats(w);
      const earn = earnTable(w, 15).map((r, i) => `<tr><td>${i + 1}</td><td>${nameLink(r.id, r.name)}</td><td class="num">${eur(r.money)}</td></tr>`).join('');
      const tt = titles.slice(0, 15).map((t, i) => `<tr><td>${i + 1}</td><td>${nameLink(t.id, t.name)}</td><td>${t.titles}</td><td>${t.majors}</td><td>${t.worlds}</td></tr>`).join('');
      const hist = [...w.history].reverse().slice(0, 12).map((h) => `<tr><td>${h.year}</td><td>${esc(h.number1.name)}</td><td class="num">${eur(h.number1.money)}</td><td>${esc(w.winners?.find((x) => x.e === 'worlds' && yearOf(x.w) === h.year)?.n ?? '–')}</td></tr>`).join('');
      const pl = (list) => list.map((x) => `${nameLink(x.id, x.name)} (${Math.floor(x.age)})`).join(', ');
      const news = [...w.news].reverse().slice(0, 10).map((n) => `<li><span class="muted">${weekTag(n.week - 1)}</span> ${esc(n.text)}</li>`).join('');
      body = `
        <section class="panel wide"><h3>Karrieregewinn (seit Beginn der Aufzeichnung)</h3><div class="tablewrap"><table class="stats"><thead><tr><th>#</th><th>Name</th><th>Preisgeld</th></tr></thead><tbody>${earn || '<tr><td colspan="3" class="muted">Noch nichts.</td></tr>'}</tbody></table></div></section>
        <section class="panel wide"><h3>Meiste Titel ${info('Zählt Siege ab Players Championship. Majors sind WM, World Masters, UK Open, Premier League, European Open, World Matchplay, World Grand Prix, European Championship, Grand Slam und Players Championship Finals.', 'Meiste Titel')}</h3><div class="tablewrap"><table class="stats"><thead><tr><th>#</th><th>Name</th><th>Titel</th><th>Majors</th><th>WM</th></tr></thead><tbody>${tt || '<tr><td colspan="5" class="muted">Noch keine Titel.</td></tr>'}</tbody></table></div></section>
        <section class="panel wide"><h3>Nummer 1 und Weltmeister der Jahre</h3><div class="tablewrap"><table class="stats"><thead><tr><th>Jahr</th><th>Nummer 1</th><th>Preisgeld</th><th>Weltmeister</th></tr></thead><tbody>${hist || '<tr><td colspan="4" class="muted">Erste Jahreswertung nach 52 Wochen.</td></tr>'}</tbody></table></div></section>
        <section class="panel wide"><h3>Das Feld</h3>
          <p class="small">${fs.count} aktive Spieler · Durchschnittsalter ${fmt1(fs.meanAge)} · mittlere Stärke ${fmt1(fs.meanOvr)}</p>
          <p class="small"><b>Stärkste:</b> ${pl(fs.strongest)}</p>
          <p class="small"><b>Jüngste:</b> ${pl(fs.youngest)}</p>
          <p class="small"><b>Älteste:</b> ${pl(fs.oldest)}</p>
          <p class="small"><b>Länder in den Top 128:</b> ${fs.countries.map(([c, n]) => `${esc(country(c))} ${n}`).join(' · ')}</p></section>
        <section class="panel wide"><h3>Nachrichten</h3><ul class="log">${news || '<li class="muted">Noch nichts passiert.</li>'}</ul></section>`;
    }
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>Welt</h1><span class="muted">Woche ${weekNo(w.week)} · Saison ${yearOf(w.week)} · ${w.players.length} aktive Spieler</span></div>
          <div class="actions">${this.tabs()}</div>
        </header>
        <div class="chips wnav">${nav}</div>
        <div class="cgrid">${body}</div>
      </main>`;
  }

  /** Echte Daten eines Profis (Stand Januar 2027). */
  realFacts(p) {
    if (p.human || !this.world.real) return '';
    if (!p.pro) return '<p class="muted small">Erfundener Spieler.</p>';
    const { avg, n, rank, money, born } = p.pro;
    const est = [!avg && 'Average', !born && 'Alter'].filter(Boolean);
    return `<p class="small"><b>Echt, Januar 2027:</b> Platz ${rank} mit ${eur(money)}${avg ? ` · Ø ${fmt1(avg)} in der Saison 2026 (${n} ${n === 1 ? 'Match' : 'Matches'})` : ''}${est.length ? ` · geschätzt: ${est.join(' und ')}` : ''}</p>`;
  }

  finAct(fn) {
    try { this.c = { ...this.c, fin: fn(finOf(this.c)) }; this.notice = null; } catch (err) { this.notice = err.message; }
    this.persist();
    this.render();
  }

  renderFinance() {
    const fin = finOf(this.c);
    const last = fin.last;
    const sponsors = fin.sponsors.map((s) => `<li><b>${esc(s.name)}</b>: ${eur(s.weekly)} pro Woche, Titelprämie ${eur(s.bonus)}, nur solange du Weltrangliste ≤ ${s.maxRank} hältst (bis ${weekTag(s.until - 1)})</li>`).join('');
    const items = last ? last.items.map((i) => `<li class="${i.amount < 0 ? 'bad' : 'up'}">${i.amount < 0 ? '−' : '+'}${eur(Math.abs(i.amount))} <span class="muted">${esc(i.label)}</span></li>`).join('') : '';
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Finanzen</h1><span class="muted">${esc(this.p.name)} · Ruf ${Math.round(fin.reputation)}/100</span></div><div class="actions">${this.tabs()}</div></header>
        <div class="cgrid">
          <section class="panel wide">
            <h3>Kasse: <span class="${fin.cash < 0 ? 'bad' : ''}">${eur(fin.cash)}</span> ${info(`Fixkosten pro Woche: ${eur(weeklyCost(fin))} (Lebenshaltung ${eur(LIVING)}). Insgesamt gewonnen: Preisgeld ${eur(fin.totals.prize)}, Sponsoren ${eur(fin.totals.sponsor)}, Exhibitions ${eur(fin.totals.exhib ?? 0)}, Liga ${eur(fin.totals.liga ?? 0)}, Nebenjob ${eur(fin.totals.job)}; ausgegeben ${eur(fin.totals.spent)}.`, 'Finanzen')}</h3>
            ${fin.cash < 0 ? '<p class="bad">Pleite: kostenpflichtige Turniere sind gesperrt, bis die Kasse wieder im Plus ist. Nebenjob, günstige Turniere und Preisgeld bringen dich zurück.</p>' : ''}
            ${last ? `<p class="small"><b>Letzte Woche:</b> ${last.net >= 0 ? '+' : '−'}${eur(Math.abs(last.net))}</p><ul class="log">${items}</ul>` : '<p class="muted small">Noch keine Abrechnung.</p>'}
            ${last?.forcedJob ? '<p class="bad small">Die Kasse war leer: du arbeitest wieder nebenher.</p>' : ''}
            ${last?.ended?.length ? `<p class="bad small">Vertrag beendet: ${last.ended.map((e) => `${esc(e.name)} (${esc(e.why)})`).join(', ')}</p>` : ''}
          </section>
          <section class="panel">
            <h3>Nebenjob</h3>
            <p class="small">${fin.job ? `Du arbeitest nebenher: +${eur(JOB_PAY)} pro Woche.` : 'Du bist Vollzeit-Spieler: kein Zusatzeinkommen, mehr Zeit zum Üben und Spielen.'}</p>
            <div class="actions"><button data-act="job">${fin.job ? 'Job kündigen' : 'Wieder arbeiten'}</button></div>
          </section>
          <section class="panel wide">
            <h3>Sponsoren (${fin.sponsors.length}/${MAX_SPONSORS})</h3>
            <ul class="log">${sponsors || '<li class="muted">Keine Verträge.</li>'}</ul>
            <p class="small">${fin.offers.length ? `${fin.offers.length} Angebot${fin.offers.length > 1 ? 'e' : ''} im <button data-act="tab-inbox">Posteingang öffnen</button>.` : 'Keine offenen Angebote.'}</p>
          </section>
        </div>
      </main>`;
  }

  renderHistory() {
    const matches = this.c.matches ?? [];
    const rec = recordsOf(matches);
    const h2h = headToHead(matches);
    const titles = titlesOf(this.world?.results);
    const trend = trendOf(this.c.real, matches);
    const avgChart = lineChart({ title: 'Verlauf des geschätzten Averages', minSpan: 12, points: trend.points.map((p) => ({ week: p.week, v: p.avg })), dots: trend.dots.map((d) => ({ week: d.week, v: d.avg, won: d.won, label: `${weekTag(d.week)}: Ø ${fmt1(d.avg)} (${d.won ? 'Sieg' : 'Niederlage'})` })) });
    const dblChart = lineChart({ title: 'Verlauf der geschätzten Doppelquote', minSpan: 0.1, fmt: (v) => `${(v * 100).toFixed(1).replace('.', ',')} %`, points: trend.points.map((p) => ({ week: p.week, v: p.dbl })) });
    const rows = h2h.slice(0, 12).map((e) => `<tr><td>${esc(e.name)}${e.rival ? ' <span class="tag">Rivale</span>' : ''}</td><td>${e.played}</td><td>${e.won}–${e.lost}</td><td>${e.legsFor}:${e.legsAgainst}</td><td>${e.form}</td></tr>`).join('');
    const list = recent(matches, 12).map((m) => `<li><span class="muted">${weekTag(m.week)}</span> <b class="${m.won ? 'up' : 'bad'}">${m.won ? 'S' : 'N'}</b> ${esc(m.name)} ${m.legs[0]}:${m.legs[1]}${m.ev ? ` <span class="muted small">${esc(m.ev)}${m.round ? `, ${esc(m.round)}` : ''}${m.friendly ? ', Trainingsmatch' : ''}</span>` : m.friendly ? ' <span class="muted small">Trainingsmatch</span>' : ''}${m.avg !== undefined ? ` <span class="muted small">Ø ${fmt1(m.avg)}</span>` : ''}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Meine Karriere</h1><span class="muted">${esc(this.p.name)} · Woche ${weekNo(this.week)}</span></div><div class="actions">${this.tabs()}</div></header>
        <div class="cgrid">
          ${this.statsPanel(matches)}
          ${this.seasonPanel(matches)}
          ${`<section class="panel"><h3>Average (geschätzt) ${info(`Linie: Schätzwert aus allen Würfen, neuere zählen mehr. ● Sieg, ○ Niederlage: Average im einzelnen Match.`, 'Average')}</h3>${avgChart}</section>
          <section class="panel"><h3>Doppelquote (geschätzt) ${info(`Treffer je Doppelversuch. Mit wenigen Versuchen schwankt der Wert stark.`, 'Doppelquote')}</h3>${dblChart}</section>`}
          <section class="panel wide"><h3>Bilanz gegen Gegner ${info(`Rivale: ab ${3} Duellen. Form: die letzten fünf Duelle (S Sieg, N Niederlage), älteste links.`, 'Bilanz')}</h3>
            ${rows ? `<table class="stats"><thead><tr><th>Gegner</th><th>Duelle</th><th>S–N</th><th>Legs</th><th>Form</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted small">Noch keine Duelle.</p>'}</section>
          <section class="panel wide"><h3>Letzte Matches</h3><ul class="log">${list || '<li class="muted">Noch keine.</li>'}</ul></section>
          ${titles.length ? `<section class="panel wide"><h3>Titel</h3><ul class="log">${titles.slice(-12).reverse().map((t) => `<li><span class="muted">${weekTag(t.week)}</span> <b>${esc(t.name)}</b>${t.prize ? `, ${eur(t.prize)}` : ''}</li>`).join('')}</ul></section>` : ''}
        </div>
      </main>`;
  }

  // Kennzahlen für einen Zeitraum und eine Matchart, mit Vergleich zum vorherigen gleich langen Zeitraum
  statsPanel(matches) {
    const week = this.c.week;
    const sel = select(matches, { week, period: this.period, kind: this.kind });
    const a = aggregate(sel);
    const comparable = PERIODS.find((x) => x.id === this.period)?.weeks || this.period === 'season';
    const prev = comparable ? aggregate(select(matches, { week, period: this.period, kind: this.kind, previous: true })) : null;
    const d = prev ? delta(a, prev) : null;
    const n1 = (v) => (v === null ? '–' : fmt1(v));
    const pct = (v) => (v === null ? '–' : `${(v * 100).toFixed(1).replace('.', ',')} %`);
    const arrow = (v, scale = 1, unit = '') => (v === null || d === null ? '' : `<em class="${v >= 0 ? 'up' : 'bad'}">${v >= 0 ? '▲' : '▼'} ${Math.abs(v * scale).toFixed(1).replace('.', ',')}${unit} zum Zeitraum davor</em>`);
    const t = (label, value, sub = '') => `<div class="tile"><span>${label}</span><b>${value}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
    const short = { '4w': '4 W', '13w': '3 M', season: 'Saison', '52w': 'Jahr', all: 'Alle', tour: 'Turniere', liga: 'Liga', exhib: 'Exhib.', train: 'Training' };
    const chips = (list, cur, prefix) => list.map((x) => `<button role="tab" aria-selected="${x.id === cur}" class="${x.id === cur ? 'on' : ''}" data-act="${prefix}-${x.id}">${short[x.id] ?? x.label}</button>`).join('');
    const note = a.withThrows < a.matches ? `${a.matches - a.withThrows} Match${a.matches - a.withThrows > 1 ? 'es' : ''} ohne gespeicherte Würfe` : '';
    const f3note = a.known && a.known < a.withThrows ? `aus ${a.known} von ${a.withThrows} Matches` : '';
    return `<section class="panel wide"><h3>Meine Statistik ${info(`Die Werte kommen aus den eingetippten Aufnahmen deiner Matches (Turnier, Exhibition, Trainingsmatch), nicht aus Übungen. ${note}${a.matches && !a.known ? ' First 3/First 9 gibt es erst für Matches ab dieser Version.' : ''} Average = Punkte ÷ Darts × 3; First 3 = Mittel der ersten Aufnahme eines Legs, First 9 = Mittel der ersten drei Aufnahmen (Darts × 3).`, 'Meine Statistik')}</h3>
      <div class="seg" role="tablist">${chips(PERIODS, this.period, 'period')}</div>
      <div class="seg" role="tablist">${chips(KINDS, this.kind, 'kind')}</div>
      <div class="tiles">
        ${t('Matches', a.matches, `${a.won} Siege · ${a.lost} Niederlagen${a.winRate !== null ? ` · ${Math.round(a.winRate * 100)} %` : ''}`)}
        ${t('Average', n1(a.avg), arrow(d?.avg))}
        ${t('Doppelquote', pct(a.dbl), a.tries ? `${a.hits} / ${a.tries}${d?.dbl != null ? ' ' + arrow(d.dbl, 100, ' Pkt.') : ''}` : '')}
        ${t('180er', a.c180, `140+: ${a.c140} · 100+: ${a.c100}`)}
        ${t('First 3 Darts Ø', n1(a.first3), `erste Aufnahme je Leg${f3note ? ' · ' + f3note : ''}${arrow(d?.first3)}`)}
        ${t('First 9 Darts Ø', n1(a.first9), `erste 3 Aufnahmen je Leg${arrow(d?.first9)}`)}
        ${t('Höchstes Finish', a.highestFinish ?? '–')}
        ${t('Bestes Leg', a.bestLeg ? `${a.bestLeg} Darts` : '–')}
        ${t('Legs', `${a.legsFor}:${a.legsAgainst}`, a.legsFor + a.legsAgainst ? `${Math.round((a.legsFor / (a.legsFor + a.legsAgainst)) * 100)} % gewonnen` : '')}
      </div>
      ${sel.length ? '' : '<p class="muted small">In diesem Zeitraum gibt es keine Matches.</p>'}
      </section>`;
  }

  seasonPanel(matches) {
    const rows = bySeason(matches, this.kind);
    if (!rows.length) return '';
    const n1 = (v) => (v === null ? '–' : fmt1(v));
    const pct = (v) => (v === null ? '–' : `${Math.round(v * 100)} %`);
    return `<section class="panel wide"><h3>Saison für Saison ${info('Eine Saison hat 52 Wochen. Es gilt die oben gewählte Matchart.', 'Saison für Saison')}</h3><div class="tablewrap"><table class="stats"><thead><tr><th>Saison</th><th>Matches</th><th>S–N</th><th>Ø</th><th>Doppel</th><th>180er</th><th>First 3</th><th>First 9</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r.season}</td><td>${r.matches}</td><td>${r.won}–${r.lost}</td><td>${n1(r.avg)}</td><td>${pct(r.dbl)}</td><td>${r.c180}</td><td>${n1(r.first3)}</td><td>${n1(r.first9)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }

  standing(table) {
    const me = table.find((r) => r.id === HUMAN_ID);
    if (!me) return '';
    const q = this.world.qualified.includes(HUMAN_ID);
    const until = this.world.cards[HUMAN_ID];
    return `<p>Weltrangliste: Platz <b>${me.rank}</b> (${eur(me.money)}) · ${me.tourCard ? `<span class="up">Tourkarte${me.rank > RANK_CARDS && until ? ` (Q-School, bis ${weekTag(until - 1)})` : ''}</span>` : 'keine Tourkarte'}${q ? ' · <span class="up">für die WM qualifiziert</span>' : ''}</p>`;
  }

  /** Kalender: Monatsübersicht (wischen oder Pfeile), darunter die gewählte Woche. */
  calendarState() {
    const w = this.world;
    const lo = monthOfWeek(0);
    const hi = monthOfWeek(w.week + 100);
    const cur = monthOfWeek(w.week);
    if (this.calMonth === null) this.calMonth = cur;
    this.calMonth = Math.min(hi, Math.max(lo, this.calMonth));
    if (this.calSel === null) this.calSel = w.week;
    return { lo, hi, cur };
  }

  calStep(dir) {
    const { lo, hi } = this.calendarState();
    const next = this.calMonth + dir;
    if (next < lo || next > hi) return;
    this.calMonth = next;
    this.calRefresh(dir);
  }

  calRefresh(dir) {
    const el = this.root.querySelector('.calwrap');
    if (!el) return;
    el.innerHTML = this.calHtml();
    const g = el.querySelector('.mgrid');
    if (g && dir) g.classList.add(dir > 0 ? 'in-right' : 'in-left');
  }

  /** Einträge einer Woche: Turniere mit Berechtigung (aus humanCalendar) oder, außerhalb des Planungsfensters, nur die Vorlagen. */
  calEntry(week, cal) {
    const w = this.world;
    return cal.find((c) => c.week === week) ?? { week, events: weekEvents(week).map((id) => ({ id, ev: EVENTS[id], at: eventInfo(week, id), ok: false, reason: week < w.week ? '' : 'noch nicht planbar', entered: isEntered(w, week, id) })) };
  }

  calHtml() {
    const w = this.world;
    const { lo, hi, cur } = this.calendarState();
    const cal = humanCalendar(w, 110);
    // Ligawochen: Spielplan der laufenden Saison, dazu gespielte Ligaspiele früherer Saisons
    const plan = active(this.c.liga) ? fixtures(this.c.liga) : [];
    const done = new Set([...plan.filter((f) => f.res).map((f) => f.week), ...(this.c.matches ?? []).filter((m) => m.ev === LIGA_NAME).map((m) => m.week)]);
    const liga = new Set([...plan.map((f) => f.week), ...done]);
    const rows = monthRows(this.calMonth).map((r) => {
      const days = r.days.map((d) => `<i class="${d.inMonth ? '' : 'out'}">${d.d}</i>`).join('');
      if (r.week === null) return `<div class="wk none"><span class="kw"></span><span class="days">${days}</span></div>`;
      const c = this.calEntry(r.week, cal);
      const mine = enteredOf(c.events);
      const entered = mine.length > 0;
      const res = w.results.find((x) => x.week === r.week && x.human);
      const played = !!res;
      const top = (res && c.events.find((e) => e.id === res.id)) ?? mine[0] ?? c.events[0]; // das größte Turnier der Woche, auch wenn du (noch) nicht darfst
      const past = r.week < w.week;
      const label = top ? `${played ? '✓ ' : ''}${!played && mine.length > 1 ? mine.map((e) => e.at.short).join(' + ') : top.at.short}${c.events.length > 1 && !entered && !played ? ` +${c.events.length - 1}` : ''}` : '';
      const cls = ['wk', r.week === w.week ? 'now' : '', r.week === this.calSel ? 'sel' : '', past ? 'past' : '', r.belongs ? '' : 'edge'].join(' ');
      const mk = top ? `<span class="mk t${top.ev.tier} ${entered || played ? 'in' : past || c.events.some((e) => e.ok && e.id !== 'amateur') ? '' : 'lock'}">${esc(label)}</span>` : '';
      return `<button class="${cls}" data-act="calweek" data-week="${r.week}" aria-label="Woche ${weekNo(r.week)}, ${esc(weekRange(r.week))}${label ? `, ${esc(label)}` : ''}${liga.has(r.week) ? ', Ligaspiel' : ''}"><span class="kw">${weekNo(r.week)}${liga.has(r.week) ? `<em class="${done.has(r.week) ? 'done' : ''}">Liga</em>` : ''}</span><span class="days">${days}</span>${mk}</button>`;
    }).join('');
    const nav = (dir, dis) => `<button class="mnav" data-act="cal-${dir}" ${dis ? 'disabled' : ''} aria-label="${dir === 'prev' ? 'Vorheriger Monat' : 'Nächster Monat'}"><i class="chev ${dir}"></i></button>`;
    const head = `<div class="mhead">${nav('prev', this.calMonth <= lo)}<div class="mtitle"><b>${esc(monthLabel(this.calMonth))}</b>${this.calMonth !== cur ? '<button class="quiet" data-act="cal-today">Heute</button>' : '<span class="muted small">Saison ' + (Math.floor(w.week / 52) + 1) + '</span>'}</div>${nav('next', this.calMonth >= hi)}</div>`;
    return `${head}<div class="dow"><span></span>${DOW.map((d) => `<i>${d}</i>`).join('')}</div><div class="mgrid">${rows}</div>${this.weekDetail(cal)}`;
  }

  weekDetail(cal) {
    const w = this.world;
    const week = this.calSel;
    const c = this.calEntry(week, cal);
    const running = week === w.week && !!w.session; // Turnierwoche läuft: An- und Abmelden ist vorbei
    const when = (x) => `${dayRange(week, x.day, x.days)}${x.place && !(x.title ?? '').endsWith(x.place) ? `, ${esc(x.place)}` : ''}${x.open ? ' (Termin noch nicht bestätigt)' : ''}`;
    const shows = weekShows(week).map((x) => `${esc(x.title)}, ${when(x)}`).join(' · ');
    const items = [...c.events].sort((a, b) => a.at.day - b.at.day).map((e) => {
      const cost = eventCost(e.id);
      const other = c.events.filter((x) => x.entered && slotOf(x.id) !== slotOf(e.id)).reduce((a, x) => a + eventCost(x.id), 0);
      const afford = canAfford(finOf(this.c), e.id, other);
      const past = week < w.week;
      const btn = past ? '' : running ? (e.entered ? '<span class="up">✓ läuft gerade</span>' : '') : e.entered
        ? `<span class="up">✓ angemeldet</span> <button data-act="leave" data-week="${week}" data-ev="${e.id}">Abmelden</button>`
        : e.ok && afford ? `<button class="primary" data-act="enter" data-week="${week}" data-ev="${e.id}">Anmelden</button>` : `<span class="muted small">${e.ok ? `zu wenig Geld (kostet ${eur(cost)})` : esc(e.reason)}</span>`;
      return `<li class="${e.ok || past ? '' : 'muted'}"><b>${esc(e.at.title)}</b> <span class="muted small">${when(e.at)} · ${TIER_NAMES[e.ev.tier]}${cost ? ` · Kosten ${eur(cost)}` : ''}</span> ${info(`${e.ev.size} Plätze. Zugang: ${e.ev.entry}. Modus: ${describeFormat(e.ev)}.`, e.ev.name)}${btn ? `<span class="acts">${btn}</span>` : ''}</li>`;
    }).join('');
    const lf = active(this.c.liga) ? fixtures(this.c.liga).find((f) => f.week === week) : null;
    const due = this.ligaDue();
    const ligaItem = lf ? `<li><b>${LIGA_NAME}</b> <span class="muted small">${DIVISIONS[this.c.liga.mine].name} · Spieltag ${lf.md + 1}</span><br><span class="small">${lf.home ? 'daheim' : 'auswärts'} gegen ${esc(nameOf(this.c.liga, lf.oppId))}${lf.res ? ` <b class="${lf.res[0] > lf.res[1] ? 'up' : 'bad'}">${lf.res[0]}:${lf.res[1]}</b>` : ''}</span>${due?.md === lf.md ? '<span class="acts"><button class="primary" data-act="liga-play">Spielen</button></span>' : ''}</li>` : '';
    const res = w.results.filter((r) => r.week === week && (r.human || r.tier >= 2)).map((r) => `<li><b>${esc(r.name)}</b>${r.winner ? `: ${esc(r.winner)}${r.finalist ? ` vor ${esc(r.finalist)}` : ''}` : ''}${r.human ? ` · <span class="${r.winnerId === HUMAN_ID ? 'up' : ''}">Du: ${esc(r.human.text)}${r.human.prize ? `, ${eur(r.human.prize)}` : ''}</span>` : ''}</li>`).join('');
    const tag = week === w.week ? 'diese Woche' : week < w.week ? 'vorbei' : `in ${week - w.week} Woche${week - w.week > 1 ? 'n' : ''}`;
    return `<div class="wdetail"><div class="wd-head"><h3>Woche ${weekNo(week)} · ${esc(weekRange(week))}</h3><span class="wtag ${week === w.week ? 'now' : ''}">${tag}</span></div>
      ${res ? `<ul class="log wres">${res}</ul>` : ''}
      <ul class="log">${ligaItem}${items || '<li class="muted">Kein Turnier.</li>'}${shows ? `<li class="muted small">Außerdem: ${shows} ${info('Diese Termine stehen im PDC-Kalender, werden im Spiel aber nicht einzeln gespielt. Die Premier League spielst du komplett in der Woche ihres Finalabends.', 'Nur zur Info')}</li>` : ''}</ul></div>`;
  }

  renderCalendar() {
    const w = this.world;
    const table = rankTable(w.players, w.ledger, w.week, w.cards);
    const p = this.p;
    const results = [...w.results].reverse().filter((r) => r.human || r.tier >= 2).slice(0, 14).map((r) => `<li><span class="muted">${weekTag(r.week)}</span> <b>${esc(r.name)}</b>${r.winner ? `: ${esc(r.winner)}${r.finalist ? ` vor ${esc(r.finalist)}` : ''}` : ` (${r.survivors} ${r.id === 'qschool' ? 'Tourkarten' : 'Qualifizierte'})`}${r.human ? ` · <span class="${r.winnerId === HUMAN_ID ? 'up' : ''}">Du: ${esc(r.human.text)}${r.human.prize ? `, ${eur(r.human.prize)}` : ''}</span>` : ''}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead">
          <div><h1>Kalender</h1><span class="muted">${esc(p.name)} · Woche ${weekNo(w.week)}</span></div>
          <div class="actions">${this.tabs()}</div>
        </header>
        <section class="calwrap">${this.calHtml()}</section>
        <div class="cgrid">
          <section class="panel wide">
            <h3>Dein Stand ${info(`Termine und Orte folgen dem PDC-Kalender 2027; spätere Saisons wiederholen ihn. In einer Woche kannst du unter der Woche eine Players Championship und am Wochenende ein weiteres Turnier spielen. Turniere sind K.-o.-Systeme: jede Runde ist ein Spiel, das du selbst spielst. Wer Preisgeld sammelt, steigt in der Rangliste; die Top ${RANK_CARDS} haben die Tourkarte, dazu gibt es Karten über die Q-School in der ersten Januarwoche.`, 'Turnierkalender')}</h3>
            ${this.standing(table)}
          </section>
          ${this.prizePanel()}
          <section class="panel wide"><h3>Letzte Ergebnisse</h3><ul class="log">${results || '<li class="muted">Noch keine Ergebnisse.</li>'}</ul></section>
        </div>
      </main>`;
  }

  /** Wischen im Monatsgitter wechselt den Monat. Einmal für die Ansicht: pointerup am Fenster zählt auch über den Rand hinaus. */
  bindSwipe() {
    let from = null;
    this.onDown = (e) => { from = e.target.closest?.('.calwrap') && !e.target.closest('.wdetail') ? { x: e.clientX, y: e.clientY } : null; };
    this.onUp = (e) => {
      if (!from) return;
      const dx = e.clientX - from.x; const dy = e.clientY - from.y;
      from = null;
      if (Math.abs(dx) <= 48 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
      this._swiped = true;
      setTimeout(() => { this._swiped = false; }, 350);
      this.calStep(dx < 0 ? 1 : -1);
    };
    this.onCancel = () => { from = null; };
    this.root.addEventListener('pointerdown', this.onDown);
    this.root.addEventListener('pointercancel', this.onCancel);
    window.addEventListener('pointerup', this.onUp);
  }

  persist() { this.onSave(this.c); }
  destroy() {
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('pointerdown', this.onDown);
    this.root.removeEventListener('pointercancel', this.onCancel);
    window.removeEventListener('pointerup', this.onUp);
    this.root.classList.remove('still');
    this.root.innerHTML = '';
    delete this.root.dataset.tab;
  }
}
