// Spieler- und Trainingsansicht (Phase 2). Zeigt nur an; alle Regeln liegen in core/player.js.
import { overall } from '../core/player.js';
import { rankTable, strengthRank, TOUR_CARDS } from '../core/ranking.js';
import { humanCalendar, pendingOf, HUMAN_ID } from '../core/world.js';
import { TIER_NAMES, RANK_CARDS, describeFormat, EVENTS, PRIORITY, prizeTable } from '../core/calendar.js';
import { finOf, canAfford, canAffordExhibition, eventCost, weeklyCost, acceptOffer, declineOffer, setJob, MAX_SPONSORS, LIVING, JOB_PAY } from '../core/economy.js';
import { COUNTRIES } from '../core/names.js';
import { CATALOG, measureOf } from '../core/drills.js';
import { estimate, practiceSession, recordSession, advanceRealWeek, needsTest, TEST_LEGS } from '../core/reallife.js';
import { recordsOf, headToHead, recent, titlesOf, trendOf } from '../core/history.js';
import { lineChart } from './chart.js';
import { esc, fmt1 } from './dom.js';

export const CAREER_KEY = 'darts:career';

const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} £`;

export class TrainingView {
  constructor(root, career, { onTest, onSave, onExit, onPlay, opponents, world, onStep, onEnter, onPlayWorld, onExhibition, onDrill }) {
    this.root = root;
    this.c = career;
    this.world = world;     // Welt (Phase 3) oder null
    this.onStep = onStep;   // (Karriere) → { world, pending }: eine Weltwoche; hält an, wenn ein Spiel des Menschen ansteht
    this.onEnter = onEnter; // (Woche, Turnier-ID | null) → neue Welt: Anmeldung
    this.onExhibition = onExhibition; // (Einladungs-ID, Karriere) → startet die Exhibition
    this.onDrill = onDrill;           // ('scoring' | 'bobs27', Karriere) → startet ein Trainingsspiel
    this.onPlayWorld = onPlayWorld; // (Karriere) → startet das offene Turnierspiel im Matchbildschirm
    this.tab = 'logbuch';
    this.rows = 40;
    this.onTest = onTest;   // Real-Life: startet die Testphase
    this.onSave = onSave;
    this.onExit = onExit;
    this.onPlay = onPlay;
    this.opponents = opponents;
    this.onClick = (e) => this.handleClick(e);
    this.root.addEventListener('click', this.onClick); // einmalig (Delegation), render() ersetzt nur den Inhalt
    this.render();
  }

  get p() { return this.c.player; }

  render() {
    if (this.tab === 'welt' && this.world) return this.renderWorld();
    if (this.tab === 'kalender' && this.world) return this.renderCalendar();
    if (this.tab === 'finanzen') return this.renderFinance();
    if (this.tab === 'historie') return this.renderHistory();
    return this.renderLogbook();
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

  renderLogbook() {
    const p = this.p;
    const real = this.c.real;
    const e = estimate(real, this.c.week);
    const blocked = !!this.pending() || needsTest(real);
    const tested = e.known;
    const rows = [['scoring', 'Scoring'], ['doubles', 'Doppel']].map(([a, l]) => `<div class="arow"><span>${l}</span><div class="mbar"><i style="width:${tested ? p.ratings[a] : 0}%"></i></div><b>${tested ? Math.round(p.ratings[a]) : '–'}</b><em class="muted">${!tested ? '' : a === 'scoring' ? `Ø ${fmt1(e.avg)}` : `${Math.round(e.dbl * 100)} %`}</em></div>`).join('');
    const test = needsTest(real);
    const hist = [...real.sessions].reverse().slice(0, 8).map((s) => `<li><span class="muted">W${s.week}</span> ${s.kind === 'match' ? (s.friendly ? 'Freundschaftsspiel' : 'Match') : s.kind === 'test' ? 'Testphase' : s.kind === 'drill' ? s.name : 'Training'}: ${s.darts} Darts${s.dblOnly || s.info ? '' : `, Ø ${fmt1((s.points / s.darts) * 3)}`}${s.tries ? `, Doppel ${s.hits}/${s.tries}` : ''}${s.c180 ? `, ${s.c180}× 180` : ''}</li>`).join('');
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
          ${this.exhibitionPanel(blocked)}
          <section class="panel wide">
            <h3>Trainingsspiele (zählen für deine Werte, nicht für die Rangliste)</h3>
            ${this.drillCatalog(test)}
            <p class="small"><b>Trainingsmatch gegen einen Gegner</b></p>
            <div class="slots">
              <label>Gegner<select id="opp">${this.opponents.map((o) => `<option value="${o.id}">${esc(o.name)} · ${esc(o.tier)}</option>`).join('')}</select></label>
              <label>Format<select id="fmt"><option value="legs3">Erster auf 3 Legs</option><option value="legs5" selected>Erster auf 5 Legs</option><option value="sets2">2 Gewinnsätze</option></select></label>
              <div class="actions" style="align-self:end"><button class="primary" data-act="play" ${test ? 'disabled' : ''}>Match starten</button></div>
            </div>
          </section>
        </div>
      </main>`;
  }

  drillCatalog(test) {
    const label = { avg: 'Average', doubles: 'Doppelquote', none: 'nur Protokoll' };
    const groups = [...new Set(CATALOG.map((c) => c.group))];
    return groups.map((g) => `<p class="small"><b>${esc(g)}</b></p><div class="drillgrid">${CATALOG.filter((c) => c.group === g).map((c) => `<button data-act="drill" data-key="${c.key}" ${test ? 'disabled' : ''}>${esc(c.label)}<span class="muted small"> · ${label[measureOf(c)]}</span></button>`).join('')}</div>`).join('')
      + '<p class="muted small">„Average“ und „Doppelquote“ fließen in deine Werte ein, „nur Protokoll“ nicht. Doppelübungen zählen nur für die Doppelquote, nie für den Average. Regeln und Quellen stehen in CONCEPT.md.</p>';
  }

  exhibitionPanel(blocked) {
    const fin = finOf(this.c);
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} £`;
    const list = (fin.exhib ?? []).map((o) => `<li><b>${esc(o.oppName)}</b> <span class="muted small">(Weltrang ${o.oppRank}) · Erster auf 3 Legs · gültig bis Woche ${o.until - 1}</span><br><span class="small">Antrittsgeld ${eur(o.fee)}, Siegprämie ${eur(o.bonus)}, Reise ${eur(o.travel)}</span>
      <button data-act="exhib" data-id="${o.id}" ${blocked || !canAffordExhibition(fin, o) ? 'disabled' : ''}>Annehmen und spielen</button></li>`).join('');
    return `<section class="panel wide"><h3>Exhibitions (Einladungen)</h3>
      <ul class="log">${list || '<li class="muted">Keine Einladung. Je höher dein Ruf, desto häufiger und besser bezahlt. Neue Einladungen kommen beim Wochenabschluss.</li>'}</ul>
      <p class="muted small">Schaukämpfe gegen bekannte Spieler: Antrittsgeld bekommst du auch bei einer Niederlage. Sie zählen nicht für die Rangliste, wohl aber für deine Werte und deinen Ruf. Beträge sind Modellwerte.</p></section>`;
  }

  prizePanel() {
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} £`;
    const items = PRIORITY.map((id) => EVENTS[id]).map((ev) => `<details><summary><b>${esc(ev.name)}</b> <span class="muted small">${TIER_NAMES[ev.tier]}${ev.ranking === false ? ' · zählt nicht für die Rangliste' : ''}</span></summary>
      <table class="stats"><tbody>${prizeTable(ev).map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${eur(r.amount)}</td></tr>`).join('')}</tbody></table></details>`).join('');
    return `<section class="panel wide"><h3>Preisgelder</h3>${items}
      <p class="muted small">Die Werte folgen den echten PDC-Preisgeldern (Welt: 2026/27, Players Championship 2026, Grand Slam, Matchplay und Grand Prix 2025, Premier League 2025, Challenge Tour 2026). Zuordnung zu den Spielnamen und Quellen stehen in CONCEPT.md. Die Preisgelder der Rangliste (Order of Merit) werden über 24 Monate gezählt.</p></section>`;
  }

  handleClick(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'menu') this.onExit();
    else if (act === 'week') this.advance(1);
    else if (act === 'weeks4') this.advance(4);
    else if (act === 'tab-logbuch') { this.tab = 'logbuch'; this.render(); }
    else if (act === 'tab-welt') { this.tab = 'welt'; this.render(); }
    else if (act === 'tab-kalender') { this.tab = 'kalender'; this.render(); }
    else if (act === 'tab-finanzen') { this.tab = 'finanzen'; this.render(); }
    else if (act === 'tab-historie') { this.tab = 'historie'; this.render(); }
    else if (act === 'job') this.finAct((f) => setJob(f, !f.job));
    else if (act === 'offer-ok') this.finAct((f) => acceptOffer(f, Number(e.target.closest('[data-act]').dataset.id), this.world?.week ?? this.c.week));
    else if (act === 'offer-no') this.finAct((f) => declineOffer(f, Number(e.target.closest('[data-act]').dataset.id)));
    else if (act === 'enter') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), e.target.closest('[data-act]').dataset.ev); this.render(); }
    else if (act === 'leave') { this.world = this.onEnter(Number(e.target.closest('[data-act]').dataset.week), null); this.render(); }
    else if (act === 'log-save') this.saveLog();
    else if (act === 'test') this.onTest(this.c);
    else if (act === 'short') { this.c = { ...this.c, real: { ...this.c.real, short: !this.c.real.short } }; this.persist(); this.render(); }
    else if (act === 'world-play') this.onPlayWorld(this.c);
    else if (act.startsWith('rows-')) { this.rows = Number(act.slice(5)); this.render(); }
    else if (act === 'drill') this.onDrill(e.target.closest('[data-act]').dataset.key, this.c);
    else if (act === 'exhib') this.onExhibition(e.target.closest('[data-act]').dataset.id, this.c);
    else if (act === 'play') this.onPlay(this.root.querySelector('#opp').value, this.root.querySelector('#fmt').value, this.c);
  }

  // Eine oder mehrere Wochen weiter; hält an, sobald ein Turnierspiel des Menschen ansteht.
  advance(n) {
    if (this.pending() || needsTest(this.c.real)) return;
    for (let i = 0; i < n; i++) {
      this.c = advanceRealWeek(this.c);
      this.persist();
      if (this.world && this.onStep) {
        const s = this.onStep(this.c);
        this.world = s.world;
        if (s.career) this.c = s.career;
        if (s.pending) break;
      }
    }
    this.persist();
    this.render();
  }

  /** Offenes Turnierspiel des Menschen (aus der gespeicherten Welt) oder null. */
  pending() { return this.world ? pendingOf(this.world) : null; }

  pendingPanel() {
    const pm = this.pending();
    if (!pm) return '';
    const o = pm.opponent;
    const f = pm.fmt;
    const fmtText = f.setsToWin > 1 ? `${f.setsToWin} Gewinnsätze zu ${f.legsToWinSet} Legs${f.twoClear ? ', Entscheidungssatz mit zwei Legs Vorsprung' : ''}` : `erster auf ${f.legsToWinSet} Legs`;
    return `<section class="panel wide pending">
      <h3>Turnierspiel wartet: ${esc(pm.tournament)}, ${esc(pm.round)}</h3>
      <p>Du gegen <b>${esc(o.name)}</b> (${Math.floor(o.age)}, Ø ${fmt1(overall(o.ratings))}) · ${fmtText}</p>
      <p class="muted small">Die Turnierwoche läuft erst weiter, wenn dein Spiel entschieden ist. Wirf es am Board und trage die Darts ein.</p>
      <div class="actions"><button class="primary" data-act="world-play">Spielen</button></div>
    </section>`;
  }

  tabs() {
    const cash = `<span class="cash ${finOf(this.c).cash < 0 ? 'bad' : ''}" title="Kasse">${eur(finOf(this.c).cash)}</span>`;
    if (!this.world) return cash;
    return `${cash}<button class="${this.tab === 'logbuch' ? 'primary' : ''}" data-act="tab-logbuch">Logbuch</button><button class="${this.tab === 'kalender' ? 'primary' : ''}" data-act="tab-kalender">Kalender</button><button class="${this.tab === 'finanzen' ? 'primary' : ''}" data-act="tab-finanzen">Finanzen</button><button class="${this.tab === 'historie' ? 'primary' : ''}" data-act="tab-historie">Historie</button><button class="${this.tab === 'welt' ? 'primary' : ''}" data-act="tab-welt">Welt</button>`;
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
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} £`;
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

  renderFinance() {
    const fin = finOf(this.c);
    const last = fin.last;
    const sponsors = fin.sponsors.map((s) => `<li><b>${esc(s.name)}</b>: ${eur(s.weekly)} pro Woche, Titelprämie ${eur(s.bonus)}, nur solange du Weltrangliste ≤ ${s.maxRank} hältst (bis Woche ${s.until})</li>`).join('');
    const offers = fin.offers.map((o) => `<li><b>${esc(o.name)}</b>: ${eur(o.weekly)} pro Woche, Titelprämie ${eur(o.bonus)}, Bedingung Weltrangliste ≤ ${o.maxRank}, ${o.length} Wochen <span class="muted">(Angebot bis Woche ${o.validUntil})</span> <button data-act="offer-ok" data-id="${o.id}" ${fin.sponsors.length >= MAX_SPONSORS ? 'disabled' : ''}>Annehmen</button> <button data-act="offer-no" data-id="${o.id}">Ablehnen</button></li>`).join('');
    const items = last ? last.items.map((i) => `<li class="${i.amount < 0 ? 'bad' : 'up'}">${i.amount < 0 ? '−' : '+'}${eur(Math.abs(i.amount))} <span class="muted">${esc(i.label)}</span></li>`).join('') : '';
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Finanzen</h1><span class="muted">${esc(this.p.name)} · Ruf ${Math.round(fin.reputation)}/100</span></div><div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div></header>
        <div class="cgrid">
          <section class="panel wide">
            <h3>Kasse: <span class="${fin.cash < 0 ? 'bad' : ''}">${eur(fin.cash)}</span></h3>
            ${fin.cash < 0 ? '<p class="bad">Pleite: kostenpflichtige Turniere sind gesperrt, bis die Kasse wieder im Plus ist. Nebenjob, günstige Turniere und Preisgeld bringen dich zurück.</p>' : ''}
            <p class="muted small">Fixkosten pro Woche: ${eur(weeklyCost(fin))} (Lebenshaltung ${eur(LIVING)}). Insgesamt gewonnen: Preisgeld ${eur(fin.totals.prize)}, Sponsoren ${eur(fin.totals.sponsor)}, Exhibitions ${eur(fin.totals.exhib ?? 0)}, Nebenjob ${eur(fin.totals.job)}; ausgegeben ${eur(fin.totals.spent)}.</p>
            ${last ? `<p class="small"><b>Letzte Woche:</b> ${last.net >= 0 ? '+' : '−'}${eur(Math.abs(last.net))}</p><ul class="log">${items}</ul>` : '<p class="muted small">Noch keine Abrechnung: sie läuft nach jeder gespielten Woche.</p>'}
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
    const trend = trendOf(this.c.real, matches);
    const avgChart = lineChart({ title: 'Verlauf des geschätzten Averages', minSpan: 12, points: trend.points.map((p) => ({ week: p.week, v: p.avg })), dots: trend.dots.map((d) => ({ week: d.week, v: d.avg, won: d.won, label: `Woche ${d.week}: Ø ${fmt1(d.avg)} (${d.won ? 'Sieg' : 'Niederlage'})` })) });
    const dblChart = lineChart({ title: 'Verlauf der geschätzten Doppelquote', minSpan: 0.1, fmt: (v) => `${(v * 100).toFixed(1).replace('.', ',')} %`, points: trend.points.map((p) => ({ week: p.week, v: p.dbl })) });
    const rows = h2h.slice(0, 12).map((e) => `<tr><td>${esc(e.name)}${e.rival ? ' <span class="tag">Rivale</span>' : ''}</td><td>${e.played}</td><td>${e.won}–${e.lost}</td><td>${e.legsFor}:${e.legsAgainst}</td><td>${e.form}</td></tr>`).join('');
    const list = recent(matches, 12).map((m) => `<li><span class="muted">W${m.week}</span> <b class="${m.won ? 'up' : 'bad'}">${m.won ? 'S' : 'N'}</b> ${esc(m.name)} ${m.legs[0]}:${m.legs[1]}${m.ev ? ` <span class="muted small">${esc(m.ev)}${m.round ? `, ${esc(m.round)}` : ''}${m.friendly ? ', Freundschaftsspiel' : ''}</span>` : m.friendly ? ' <span class="muted small">Freundschaftsspiel</span>' : ''}${m.avg !== undefined ? ` <span class="muted small">Ø ${fmt1(m.avg)}</span>` : ''}</li>`).join('');
    this.root.innerHTML = `
      <main class="career">
        <header class="chead"><div><h1>Historie</h1><span class="muted">${esc(this.p.name)} · Woche ${this.c.week}</span></div><div class="actions">${this.tabs()}<button data-act="menu">Zum Menü</button></div></header>
        <div class="cgrid">
          <section class="panel wide"><h3>Bestwerte</h3><div class="tiles">${tiles}</div>${matches.length ? '' : '<p class="muted small">Noch keine Matches. Jedes Match, das du spielst, landet hier.</p>'}</section>
          ${`<section class="panel"><h3>Average (geschätzt)</h3>${avgChart}<p class="muted small">Linie: Schätzwert aus allen Würfen, neuere zählen mehr. ● Sieg, ○ Niederlage: Average im einzelnen Match.</p></section>
          <section class="panel"><h3>Doppelquote (geschätzt)</h3>${dblChart}<p class="muted small">Treffer je Doppelversuch. Mit wenigen Versuchen schwankt der Wert stark.</p></section>`}
          <section class="panel wide"><h3>Bilanz gegen Gegner</h3>
            ${rows ? `<table class="stats"><thead><tr><th>Gegner</th><th>Duelle</th><th>S–N</th><th>Legs</th><th>Form</th></tr></thead><tbody>${rows}</tbody></table><p class="muted small">Rivale: ab ${3} Duellen. Form: die letzten fünf Duelle (S Sieg, N Niederlage), älteste links.</p>` : '<p class="muted small">Noch keine Duelle.</p>'}</section>
          <section class="panel wide"><h3>Letzte Matches</h3><ul class="log">${list || '<li class="muted">Noch keine.</li>'}</ul></section>
          ${titles.length ? `<section class="panel wide"><h3>Titel</h3><ul class="log">${titles.slice(-12).reverse().map((t) => `<li><span class="muted">W${t.week}</span> <b>${esc(t.name)}</b>${t.prize ? `, ${eur(t.prize)}` : ''}</li>`).join('')}</ul></section>` : ''}
        </div>
      </main>`;
  }

  standing(table) {
    const me = table.find((r) => r.id === HUMAN_ID);
    if (!me) return '';
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} £`;
    const q = this.world.qualified.includes(HUMAN_ID);
    const until = this.world.cards[HUMAN_ID];
    return `<p>Weltrangliste: Platz <b>${me.rank}</b> (${eur(me.money)}) · ${me.tourCard ? `<span class="up">Tourkarte${me.rank > RANK_CARDS && until ? ` (Q-School, bis Woche ${until})` : ''}</span>` : 'keine Tourkarte'}${q ? ' · <span class="up">für die WM qualifiziert</span>' : ''}</p>`;
  }

  renderCalendar() {
    const w = this.world;
    const table = rankTable(w.players, w.ledger, w.week, w.cards);
    const cal = humanCalendar(w, 10);
    const p = this.p;
    const eur = (n) => `${Math.round(n).toLocaleString('de-DE')} £`;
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
            <p class="muted small">Pro Woche kannst du bei einem Turnier antreten. Turniere sind K.-o.-Systeme: jede Runde ist ein Spiel, das du selbst spielst. Wer Preisgeld sammelt, steigt in der Rangliste; die Top ${RANK_CARDS} haben die Tourkarte (Pro Open), dazu gibt es Karten über die Q-School (Woche 2 und 28 jedes Jahres).</p>
          </section>
          <section class="panel wide"><h3>Nächste Wochen</h3>
            <table class="stats cal"><tbody>${rows}</tbody></table>
          </section>
          ${this.prizePanel()}
          <section class="panel wide"><h3>Letzte Ergebnisse</h3><ul class="log">${results || '<li class="muted">Noch keine Ergebnisse.</li>'}</ul></section>
        </div>
      </main>`;
  }

  persist() { this.onSave(this.c); }
  destroy() { this.root.removeEventListener('click', this.onClick); this.root.innerHTML = ''; }
}
