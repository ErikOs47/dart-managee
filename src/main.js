import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import './theme.css';
import './depth.css';
import { FORMATS } from './core/match.js';
import { OPPONENTS } from './core/opponents.js';
import { esc, info, installInfo, ask, askText, tell, toast } from './ui/dom.js';
import { TrainingView, CAREER_KEY, REAL_TEXT, seasonText } from './ui/career-ui.js';
import { rankTable } from './core/ranking.js';
import { finOf, settleWeek, canAfford, eventCost, refreshExhibitions, settleExhibition } from './core/economy.js';
import { createWorld, withRealPros, stepWorld, addHuman, syncHuman, resolveHumanMatch, enterEvent, leaveEvent, pendingOf, humanOf, WORLD_VERSION, HUMAN_ID } from './core/world.js';
import { toMatchPlayer } from './core/player.js';
import { makeScale, withCurve, scaleOpponent, avgFromRating, DEFAULT_SCALE } from './core/scale.js';
import { makeMatchRecord, recordMatch } from './core/history.js';
import { listSlots, createSlot, activate, deleteSlot, renameSlot, exportSlot, importSlot } from './core/saves.js';
import { RealMatch, createRealCareer, recordSession, matchSession, humanStats, scaleFormat, finishTest, GHOST, TEST_LEGS, CAREER_VERSION } from './core/reallife.js';
import { RealMatchView, REAL_SAVE_KEY, formatText } from './ui/real-ui.js';
import { LIGA_NAME, DIVISIONS, dueFixture, reportLiga, ligaPlayer, formatOf } from './core/liga.js';
import { installSound } from './ui/sound.js';
import { DrillView, DRILL_SAVE_KEY } from './ui/drill-ui.js';
import { startDrill as newDrill, drillSession, CATALOG } from './core/drills.js';
import { weekNo } from './core/gamecal.js';
import { entryList, eventInfo } from './core/calendar.js';

installInfo();
installSound();

const app = document.getElementById('app');
let view = null;

function loadCareer() {
  try {
    const raw = localStorage.getItem(CAREER_KEY);
    const c = raw ? JSON.parse(raw) : null;
    return c?.v === CAREER_VERSION && c.real ? c : null;
  } catch { return null; }
}
let warned = false;
function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); warned = false; } catch {
    if (!warned) tell('Speichern fehlgeschlagen', 'Der Speicher des Browsers ist voll oder gesperrt. Exportiere deinen Spielstand und lösche alte Spielstände im Menü.');
    warned = true;
  }
}
const saveCareer = (c) => store(CAREER_KEY, c);

const WORLD_KEY = 'darts:world';
function loadWorld() {
  try {
    const raw = localStorage.getItem(WORLD_KEY);
    const w = raw ? JSON.parse(raw) : null;
    return w?.v === WORLD_VERSION ? w : null;
  } catch { return null; }
}
const saveWorld = (w) => store(WORLD_KEY, w);

// Match in die Chronik der Karriere (Bilanz, Rekorde). stats = Statistikzeile des Menschen oder null (Simulation).
const logMatch = (career, { week = career.week, opp, won, legs, stats = null, ev = '', round = '', friendly = false }) =>
  recordMatch(career, makeMatchRecord({ week, opp: opp.id, name: opp.name, won, legs, stats, ev, round, friendly, real: !!career.real }));

const legCount = (match) => { const l = [0, 0]; for (const r of match.legResults) l[r.winner]++; return l; };

const money = (n) => `${n < 0 ? '−' : '+'}${Math.abs(Math.round(n)).toLocaleString('de-DE')} £`;

function stepWithHuman(world, career) {
  return stepWorld(syncHuman(world, career.player));
}

// Wochenabrechnung der Karriere (Preisgeld, Kosten, Sponsoren, Ruf) nach einer abgeschlossenen Welt-Woche
function bookEconomy(career, world, r) {
  if (r.pending) return career;
  const rank = rankTable(world.players, world.ledger, world.week, world.cards).find((x) => x.id === HUMAN_ID)?.rank ?? 480;
  const settled = settleWeek(finOf(career), { week: world.week - 1, rank, rows: r.events.filter((e) => e.human) }).fin;
  // Einladungen zu Exhibitions: bekannte Gegner aus den Top-Plätzen der Welt
  const table = rankTable(world.players, world.ledger, world.week, world.cards);
  const names = new Map(world.players.map((p) => [p.id, p.name]));
  const pool = table.filter((x) => x.id !== HUMAN_ID).slice(0, Math.max(16, rank) + 1).map((x) => ({ id: x.id, name: names.get(x.id), rank: x.rank }));
  return { ...career, fin: refreshExhibitions(settled, { week: world.week, seed: career.seed, pool, rank }) };
}

/** Laufende Karriere: erfundene Spieler gegen echte Profis tauschen (nach Rückfrage). */
async function swapRealPros() {
  const meta = loadRealSaved()?.meta;
  if (loadWorld()?.session || meta?.world || meta?.exhibition) return tell('Gerade nicht möglich', 'Spiel zuerst das offene Turnier oder Match zu Ende.');
  if (await ask('Echte Profis einsetzen?', REAL_TEXT, { ok: 'Einsetzen' }) !== 'ok') return;
  const world = loadWorld();
  const career = loadCareer();
  if (!world || !career || world.real || world.session) return;
  saveWorld(withRealPros(world));
  saveCareer(career.fin ? { ...career, fin: { ...career.fin, exhib: [] } } : career);
  openTraining();
  toast('Die echten Profis sind auf der Tour', 'good');
}

function openTraining() {
  view?.destroy();
  window.scrollTo(0, 0);
  const career = loadCareer();
  if (!career) return menu();

  let world = loadWorld();
  if (!world) world = createWorld({ seed: career.seed, week: career.week });
  if (!humanOf(world)) world = addHuman(world, career.player, 'DE');
  saveWorld(world);
  const ctl = {
    onStep: (c) => {
      // Anmeldung verfällt, wenn das Geld für Startgeld und Reise nicht mehr reicht
      let spent = 0;
      for (const id of entryList(world.entries[world.week])) {
        if (canAfford(finOf(c), id, spent)) { spent += eventCost(id); continue; }
        world = leaveEvent(world, world.week, id);
        toast(`${eventInfo(world.week, id).title}: Anmeldung verfallen, das Geld reicht nicht`, 'bad');
      }
      const r = stepWithHuman(world, c);
      world = r.world; saveWorld(world);
      const career = bookEconomy(c, world, r);
      return { ...r, career };
    },
    onEnter: (week, evId, on = true) => { world = on ? enterEvent(world, week, evId) : leaveEvent(world, week, evId); saveWorld(world); return world; },
    onRealPros: () => swapRealPros(),
    onPlayWorld: (c) => startRealWorld(world, c),
    onPlayLiga: (c) => startRealLiga(c, world.week),
    onLigaSkip: () => { if (loadRealSaved()?.meta?.liga) localStorage.removeItem(REAL_SAVE_KEY); },
  };
  const openMatch = loadRealSaved();
  const openDrill = loadDrillSaved();
  view = new TrainingView(app, career, {
    world,
    ...ctl,
    openMatch: openMatch && { ...matchLabel(openMatch), world: !!openMatch.meta?.world, liga: !!openMatch.meta?.liga },
    openDrill: openDrill && drillLabel(openDrill),
    onResume: () => { const s = loadRealSaved(); if (s) resumeReal(s); },
    onResumeDrill: () => { const s = loadDrillSaved(); if (s) runDrill(s); },
    onSave: saveCareer,
    onTest: (c) => startRealTest(c),
    onExhibition: (id, c) => startRealExhibition(id, c, world),
    onDrill: (key) => startDrill(key),
    onExit: menu,
    opponents: OPPONENTS,
    onPlay: (oppId, formatId, c) => startRealFriendly(oppId, formatId, c),
  });
}

// ---- Real-Life: eigene Aufnahmen eintippen, Gegner simuliert ---------------------------------------

// Weltskalierung (core/scale.js): fehlt sie (ältere Karriere), wird sie aus den aktuellen Werten festgelegt und gespeichert
function scaleFor(career) { return withCurve(plainScale(career), loadWorld()); }
function plainScale(career) {
  if (career.scale) return career.scale;
  if (!career.real || (career.real.test && !career.real.test.done)) return null;
  const w = loadWorld();
  if (!w) return null;
  const sc = makeScale(w, career.player.ratings, DEFAULT_SCALE);
  saveCareer({ ...career, scale: sc });
  return sc;
}

function realView(career, { opp, format, meta, match = null, feed = [], entry = null, onFinished, solo = false }) {
  view?.destroy();
  window.scrollTo(0, 0);
  const me = toMatchPlayer(career.player);
  const s = (Math.random() * 2 ** 31) >>> 0;
  view = new RealMatchView(app, {
    solo,
    match,
    feed,
    entry,
    build: (first) => new RealMatch({ players: [me, opp], format, seed: s, firstThrower: first, solo }),
    oppName: opp.name,
    oppInfo: solo ? '' : `Ø ${Math.round(avgFromRating(opp.ratings.scoring))}${opp.tier ? ` · ${opp.tier}` : ''}`,
    formatText: formatText(format),
    meta,
    onFinished,
    onExit: openTraining,
  });
}

/** Kurztext zu einem gespeicherten Match (Menü, Startseite). */
function matchLabel(saved) {
  const m = saved.match;
  const score = m.format.setsToWin > 1 ? `${m.sets[0]}:${m.sets[1]} Sätze` : `${m.legs[0]}:${m.legs[1]} Legs`;
  if (saved.meta?.test) return { title: 'Testphase', sub: m.finished ? 'fertig, noch nicht übernommen' : `Leg ${m.legNumber + 1} von ${m.format.legsToWinSet}` };
  if (saved.meta?.liga) return { title: `Ligaspiel gegen ${m.players[1].name}`, sub: m.finished ? `${score}, noch nicht übernommen` : score };
  return { title: `Match gegen ${m.players[1].name}`, sub: m.finished ? `${score}, noch nicht übernommen` : score };
}
const drillLabel = (st) => ({ title: CATALOG.find((x) => x.key === st.key)?.label ?? 'Übung', sub: `${st.entries.length} ${st.entries.length === 1 ? 'Eingabe' : 'Eingaben'}` });

/**
 * Es gibt nur einen Platz für ein laufendes Match. Dasselbe Match (same) oder ein beendetes, noch nicht übernommenes
 * wird fortgesetzt; bei einem anderen fragt die App nach, statt es stillschweigend zu überschreiben.
 */
async function withFreeTable(same, start) {
  const s = loadRealSaved();
  if (!s) return start();
  if (s.match.finished || same(s.meta ?? {})) return resumeReal(s);
  const { title, sub } = matchLabel(s);
  const a = await ask('Match noch offen', `${title} (${sub}) ist nicht zu Ende gespielt.`, { ok: 'Fortsetzen', alt: 'Verwerfen und neu starten' });
  if (a === 'ok') return resumeReal(s);
  if (a === 'alt') { localStorage.removeItem(REAL_SAVE_KEY); return start(); }
  return undefined;
}

// Testphase: TEST_LEGS Legs 501 ohne Gegner; liefert die Startwerte (Average, Doppelquote)
function startRealTest(career) {
  const format = { setsToWin: 1, legsToWinSet: TEST_LEGS };
  withFreeTable((m) => m.test, () => realView(career, { solo: true, opp: GHOST, format, meta: { test: true, format }, onFinished: finishRealTest }));
}

function finishRealTest(match) {
  const career = loadCareer();
  if (!career?.real || !career.real.test || career.real.test.done) return;
  const next = recordSession(career, { ...matchSession(career.week, humanStats(match)), kind: 'test' });
  const w = loadWorld();
  saveCareer({ ...next, real: finishTest(next.real), scale: w ? makeScale(w, next.player.ratings, DEFAULT_SCALE) : null });
}

// Trainingsmatch: zählt für deine Werte, nicht für die Rangliste
function startRealFriendly(oppId, formatId, career) {
  const opp = OPPONENTS.find((o) => o.id === oppId) ?? OPPONENTS[1];
  const format = scaleFormat(FORMATS[formatId] ?? FORMATS.legs5, career.real.short);
  withFreeTable(() => false, () => realView(career, { opp, format, meta: { friendly: true, oppId, format }, onFinished: (m) => finishRealFriendly(m, oppId) }));
}

function finishRealFriendly(match, oppId) {
  const career = loadCareer();
  if (!career?.real) return;
  const opp = OPPONENTS.find((o) => o.id === oppId) ?? { id: oppId, name: match.players[1].name };
  const l = legCount(match);
  saveCareer(logMatch(recordSession(career, matchSession(career.week, humanStats(match), { won: match.winner === 0, opp: oppId, friendly: true })), { opp, won: match.winner === 0, legs: [l[0], l[1]], stats: humanStats(match), friendly: true }));
}

// Exhibition: Einladung annehmen, Match gegen einen bekannten Spieler der Welt; Antrittsgeld und Ruf werden beim Ende gebucht
function startRealExhibition(offerId, career, world) {
  const offer = finOf(career).exhib?.find((o) => o.id === offerId);
  const opp = offer && world?.players.find((p) => p.id === offer.oppId);
  if (!offer || !opp) { toast('Der Gegner spielt nicht mehr, die Einladung ist hinfällig', 'bad'); return; }
  const format = scaleFormat(FORMATS[offer.format] ?? FORMATS.legs3, career.real.short);
  withFreeTable((m) => m.exhibition && m.offerId === offerId, () => realView(career, { opp: scaleOpponent(toMatchPlayer(opp), scaleFor(career)), format, meta: { exhibition: true, offerId, oppId: opp.id, format }, onFinished: (m) => finishRealExhibition(m, offerId, opp) }));
}

function finishRealExhibition(match, offerId, opp) {
  const career = loadCareer();
  if (!career?.real || !finOf(career).exhib?.some((o) => o.id === offerId)) return; // schon verbucht
  const won = match.winner === 0;
  const l = legCount(match);
  const fin = settleExhibition(finOf(career), offerId, { won });
  const booked = recordSession({ ...career, fin }, matchSession(career.week, humanStats(match), { won, opp: opp.id, friendly: true }));
  saveCareer(logMatch(booked, { opp: { id: opp.id, name: opp.name }, won, legs: [l[0], l[1]], stats: humanStats(match), ev: 'Exhibition', friendly: true }));
  toast(`Exhibition abgerechnet: ${money(finOf(booked).cash - finOf(career).cash)}`, 'good');
}

// Trainingsspiele: Zustand aus core/drills.js; beim Speichern wird eine Sitzung ins Real-Life-Protokoll geschrieben
async function startDrill(key) {
  const s = loadDrillSaved();
  if (s?.key === key) return runDrill(s);
  if (s) {
    const { title, sub } = drillLabel(s);
    const a = await ask('Übung noch offen', `${title} (${sub}) ist nicht gespeichert.`, { ok: 'Fortsetzen', alt: 'Verwerfen und neu starten' });
    if (a === 'ok') return runDrill(s);
    if (a !== 'alt') return undefined;
    localStorage.removeItem(DRILL_SAVE_KEY);
  }
  return runDrill(newDrill(key, { seed: (Math.random() * 2 ** 31) >>> 0 }));
}

function runDrill(state) {
  view?.destroy();
  window.scrollTo(0, 0);
  view = new DrillView(app, {
    state,
    onExit: openTraining,
    onFinish: (st) => {
      const career = loadCareer();
      const session = career?.real ? drillSession(career.week, st) : null;
      if (session) { saveCareer(recordSession(career, session)); toast(`${session.name} gespeichert`, 'good'); }
      openTraining();
    },
  });
}

function loadDrillSaved() {
  try {
    const st = JSON.parse(localStorage.getItem(DRILL_SAVE_KEY));
    return st?.entries?.length && CATALOG.some((c) => c.key === st.key) ? st : null;
  } catch { return null; }
}

function startRealWorld(world, career) {
  const pm = pendingOf(world);
  if (!pm) return openTraining();
  const format = scaleFormat(pm.fmt, career.real.short);
  withFreeTable((m) => m.world && m.oppId === pm.opponent.id, () => realView(career, { opp: scaleOpponent(toMatchPlayer(pm.opponent), scaleFor(career)), format, meta: { world: true, oppId: pm.opponent.id, format }, onFinished: (m) => finishRealWorld(m, pm.opponent.id) }));
}

function finishRealWorld(match, oppId) {
  const career = loadCareer();
  const world = loadWorld();
  const pm = world && pendingOf(world);
  if (!career?.real || !pm || pm.opponent.id !== oppId) return; // schon verbucht (z. B. nach Neuladen)
  const won = match.winner === 0;
  const legs = [0, 0];
  for (const r of match.legResults) legs[r.winner]++;
  // Kurzformat: Der Turnierbaum rechnet im vollen Format. Der Sieger bekommt das volle Maß, der Verlierer behält seine echten Legs/Sätze (höchstens volles Maß − 1).
  const full = pm.fmt;
  const cap = (v, max) => Math.min(v, max - 1);
  const mine = { legs: legs[0], sets: match.sets[0] };
  const theirs = { legs: legs[1], sets: match.sets[1] };
  const legPair = won ? [Math.max(mine.legs, full.legsToWinSet), cap(theirs.legs, full.legsToWinSet)] : [cap(mine.legs, full.legsToWinSet), Math.max(theirs.legs, full.legsToWinSet)];
  const setPair = full.setsToWin > 1 ? (won ? [full.setsToWin, cap(theirs.sets, full.setsToWin)] : [cap(mine.sets, full.setsToWin), full.setsToWin]) : undefined;
  const useReal = !career.real.short;
  const r = resolveHumanMatch(syncHuman(world, career.player), {
    winner: won ? HUMAN_ID : oppId,
    legs: useReal ? [legs[0], legs[1]] : legPair,
    sets: useReal ? (full.setsToWin > 1 ? [match.sets[0], match.sets[1]] : undefined) : setPair,
  });
  saveWorld(r.world);
  const week = world.week; // Turnierwoche: die Karriere zählt während des Turniers schon eine Woche weiter
  const logged = recordSession(career, matchSession(week, humanStats(match), { won, opp: oppId }));
  const chron = logMatch(logged, { week, opp: r.last.opponent, won, legs: [legs[0], legs[1]], stats: humanStats(match), ev: r.last.tournament, round: r.last.round });
  saveCareer(bookEconomy(chron, r.world, r));
  const row = r.events.find((e) => e.human);
  if (r.pending) toast(`Weiter: ${r.pending.round} gegen ${r.pending.opponent.name}`, 'good');
  else if (row) toast(`${row.name}: ${row.human.text}${row.human.prize ? `, ${money(row.human.prize)}` : ''}`, row.winnerId === HUMAN_ID ? 'good' : '');
}

// Pub-Liga (core/liga.js): dein Spiel des Spieltags; läuft neben Turnieren und Weltrangliste
function startRealLiga(career, week) {
  const f = dueFixture(career.liga, week);
  if (!f) return openTraining();
  const { mine, season, players } = career.liga;
  const opp = ligaPlayer(players[f.oppId], { ...career, scale: scaleFor(career) ?? career.scale });
  const format = scaleFormat(formatOf(mine), career.real.short);
  const meta = { liga: true, season, md: f.md, oppId: f.oppId, format };
  return withFreeTable((m) => m.liga && m.season === season && m.md === f.md, () => realView(career, { opp, format, meta, onFinished: (m) => finishRealLiga(m, meta) }));
}

function finishRealLiga(match, meta) {
  const career = loadCareer();
  const week = loadWorld()?.week ?? career?.week;
  const f = career?.liga && dueFixture(career.liga, week);
  if (!career?.real || !f || career.liga.season !== meta.season || f.md !== meta.md) return; // schon verbucht
  const won = match.winner === 0;
  const legs = legCount(match);
  const div = DIVISIONS[career.liga.mine].name;
  const stats = humanStats(match);
  const logged = logMatch(recordSession(career, matchSession(week, stats, { won, opp: meta.oppId, liga: true })), { week, opp: { id: meta.oppId, name: match.players[1].name }, won, legs, stats, ev: LIGA_NAME, round: `${div}, Spieltag ${f.md + 1}` });
  const { career: next, end } = reportLiga(logged, legs);
  saveCareer(next);
  toast(end ? seasonText(end) : `${div}: ${won ? 'Sieg' : 'Niederlage'} ${legs[0]}:${legs[1]}`, end ? (end.move < 0 ? 'bad' : 'good') : won ? 'good' : '');
}

function loadRealSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(REAL_SAVE_KEY));
    return s?.match?.players?.length === 2 && s.match.format ? s : null;
  } catch { return null; }
}

function resumeReal(saved) {
  const career = loadCareer();
  if (!career?.real) return menu();

  const m = RealMatch.fromJSON(saved.match);
  const meta = saved.meta ?? {};
  const opp = meta.world || meta.liga || meta.test || meta.exhibition ? m.players[1] : OPPONENTS.find((o) => o.id === meta.oppId) ?? m.players[1];
  realView(career, {
    opp: { ...m.players[1], tier: opp.tier }, format: m.format, meta, match: m, feed: saved.feed ?? [], entry: saved.entry ?? null,
    solo: !!meta.test,
    onFinished: (mm) => (meta.test ? finishRealTest(mm) : meta.liga ? finishRealLiga(mm, meta) : meta.exhibition ? finishRealExhibition(mm, meta.offerId, { id: meta.oppId, name: m.players[1].name }) : meta.world ? finishRealWorld(mm, meta.oppId) : finishRealFriendly(mm, meta.oppId)),
  });
}

// ---- Spielstände im Menü ------------------------------------------------------------------------

function slotsCard(slots) {
  const rows = slots.map((s) => {
    const sm = s.summary;
    const line = sm ? `${sm.real ? 'Real-Life' : 'Alte Simulation (nicht mehr spielbar)'} · ${sm.age} Jahre · Woche ${weekNo(sm.week)}${sm.week >= 52 ? `, Saison ${Math.floor(sm.week / 52) + 1}` : ''}${sm.testing ? ' · Testphase offen' : ''}` : 'leer';
    return `<div class="slotrow ${s.active ? 'active' : ''}"><div><b>${esc(s.name)}</b>${s.active ? ' <span class="tag">aktiv</span>' : ''}<br><span class="muted small">${esc(line)}</span></div>
      <div class="actions">${s.active ? '' : `<button data-slot="open" data-id="${s.id}">Laden</button>`}<button data-slot="rename" data-id="${s.id}">Umbenennen</button><button data-slot="export" data-id="${s.id}">Export</button><button class="ghost" data-slot="delete" data-id="${s.id}">Löschen</button></div></div>`;
  }).join('');
  return `<div class="card"><b>Spielstände ${info('Alles liegt nur im Speicher dieses Browsers. Wenn du Browserdaten löschst oder das Gerät wechselst, ist es weg: exportiere deshalb ab und zu.', 'Spielstände')}</b>${rows || '<p class="muted small">Noch keiner. Starte unten eine Karriere.</p>'}
    <label class="small">Spielstand importieren (Datei aus „Export“)<input id="import-file" type="file" accept=".json,application/json"></label>
    </div>`;
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function slotAction(action, id) {
  try {
    const cur = listSlots(localStorage).find((x) => x.id === id);
    if (action === 'open') { if (!cur?.summary?.real) { tell('Nicht mehr spielbar', 'Dieser Spielstand stammt aus der entfernten Simulation und lässt sich nur exportieren oder löschen.'); return; } activate(localStorage, id); openTraining(); return; }
    if (action === 'rename') {
      const name = await askText('Neuer Name', cur?.name ?? '');
      if (name === null) return;
      renameSlot(localStorage, id, name);
    } else if (action === 'export') {
      const slug = (cur?.name ?? 'karriere').toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '') || 'karriere';
      download(`darts-${slug}-woche${(cur?.summary?.week ?? 0) + 1}.json`, exportSlot(localStorage, id));
      return;
    } else if (action === 'delete') {
      if (await ask('Spielstand löschen?', `„${cur?.name}“ wird endgültig gelöscht. Exportiere vorher, wenn du ihn behalten willst.`, { ok: 'Löschen', danger: true }) !== 'ok') return;
      deleteSlot(localStorage, id);
    }
  } catch (e) { tell('Hat nicht geklappt', e.message); }
  menu();
}

function importFile(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const res = importSlot(localStorage, String(r.result), { worldVersion: WORLD_VERSION });
      tell('Importiert', res.droppedWorld ? 'Die Welt stammt aus einer anderen Version und wird beim Laden neu aufgebaut; Karriere und Werte bleiben erhalten.' : 'Der Spielstand liegt jetzt in der Liste.');
    } catch (e) { tell('Import nicht möglich', e.message); }
    menu();
  };
  r.onerror = () => tell('Import nicht möglich', 'Datei konnte nicht gelesen werden.');
  r.readAsText(file);
}

function menu() {
  view?.destroy();
  view = null;
  window.scrollTo(0, 0);
  const career = loadCareer();
  const realSaved = career ? loadRealSaved() : null;
  const drillSaved = career ? loadDrillSaved() : null;
  let slots = [];
  try { slots = listSlots(localStorage); } catch { /* Speicher gesperrt */ }
  app.innerHTML = `
    <main class="menu">
      <svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="32" cy="32" r="18" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="32" cy="32" r="7" fill="var(--red)"/></svg>
      <h1>Darts<span>Manager</span></h1>
      <p class="sub">Echte Darts. Echte Karriere.</p>
      ${career ? `<div class="card"><b>${esc(career.player.name)}</b><p class="muted">${Math.floor(career.player.age)} Jahre · Woche ${weekNo(career.week)}, Saison ${Math.floor(career.week / 52) + 1}</p><button class="primary" id="career-go">Weiter</button></div>` : ''}
      ${drillSaved ? `<div class="card"><b>Laufendes Trainingsspiel</b><p class="muted">${esc(drillLabel(drillSaved).title)} · ${drillLabel(drillSaved).sub}</p><button class="primary" id="resume-drill">Fortsetzen</button></div>` : ''}
      ${realSaved ? `<div class="card"><b>Laufendes Match</b><p class="muted">${esc(matchLabel(realSaved).title)} · ${esc(matchLabel(realSaved).sub)}</p><button class="primary" id="resume-real">Fortsetzen</button></div>` : ''}
      ${slotsCard(slots)}
      <div class="card"><b>Neue Karriere ${info('Zum Start wirfst du 10 Legs ohne Gegner am echten Board; daraus ermittelt die App deinen Average und deine Doppelquote. Danach laufen Welt, Turniere und Gegner, du tippst deine Aufnahmen ein.', 'Neue Karriere')}</b>
        <label>Name<input id="real-name" value="Du" maxlength="24"></label>
        <label>Alter<input id="real-age" type="number" min="14" max="70" value="25" inputmode="numeric"></label>
        <button class="${career ? 'ghost' : 'primary'}" id="real-new">Karriere starten</button>
      </div>
    </main>`;
  app.querySelector('#career-go')?.addEventListener('click', openTraining);
  app.querySelector('#resume-drill')?.addEventListener('click', () => runDrill(drillSaved));
  app.querySelector('#resume-real')?.addEventListener('click', () => resumeReal(realSaved));
  app.querySelector('#real-new')?.addEventListener('click', () => {
    const name = app.querySelector('#real-name')?.value.trim() || 'Du';
    const age = Math.min(70, Math.max(14, Math.floor(Number(app.querySelector('#real-age')?.value) || 25)));
    try { createSlot(localStorage, name); } catch (e) { tell('Neue Karriere nicht möglich', e.message); return; }
    saveCareer(createRealCareer({ name, seed: (Math.random() * 2 ** 31) >>> 0, age }));
    openTraining();
  });
  app.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => slotAction(b.dataset.slot, b.dataset.id)));
  app.querySelector('#import-file')?.addEventListener('change', (e) => importFile(e.target.files?.[0]));
}

menu();

// Browser bitten, den Speicher nicht von selbst zu räumen (Spielstände!)
navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
