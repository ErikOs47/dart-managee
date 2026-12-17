import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/700-italic.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/barlow-condensed/800-italic.css';
import './styles.css';
import './theme.css';
import { FORMATS } from './core/match.js';
import { OPPONENTS } from './core/opponents.js';
import { esc } from './ui/dom.js';
import { TrainingView, CAREER_KEY } from './ui/career-ui.js';
import { rankTable } from './core/ranking.js';
import { finOf, settleWeek, canAfford, refreshExhibitions, settleExhibition } from './core/economy.js';
import { createWorld, stepWorld, addHuman, syncHuman, resolveHumanMatch, enterEvent, pendingOf, humanOf, WORLD_VERSION, HUMAN_ID } from './core/world.js';
import { toMatchPlayer } from './core/player.js';
import { makeScale, scaleOpponent, DEFAULT_SCALE } from './core/scale.js';
import { makeMatchRecord, recordMatch } from './core/history.js';
import { listSlots, createSlot, activate, deleteSlot, renameSlot, exportSlot, importSlot } from './core/saves.js';
import { RealMatch, createRealCareer, recordSession, matchSession, humanStats, scaleFormat, finishTest, GHOST, TEST_LEGS, CAREER_VERSION } from './core/reallife.js';
import { RealMatchView, REAL_SAVE_KEY, formatText } from './ui/real-ui.js';
import { DrillView, DRILL_SAVE_KEY } from './ui/drill-ui.js';
import { startDrill as newDrill, drillSession, CATALOG } from './core/drills.js';

const app = document.getElementById('app');
let view = null;

function loadCareer() {
  try {
    const raw = localStorage.getItem(CAREER_KEY);
    const c = raw ? JSON.parse(raw) : null;
    return c?.v === CAREER_VERSION && c.real ? c : null;
  } catch { return null; }
}
function saveCareer(c) {
  try { localStorage.setItem(CAREER_KEY, JSON.stringify(c)); } catch { /* Speicher voll/gesperrt */ }
}

const WORLD_KEY = 'darts:world';
function loadWorld() {
  try {
    const raw = localStorage.getItem(WORLD_KEY);
    const w = raw ? JSON.parse(raw) : null;
    return w?.v === WORLD_VERSION ? w : null;
  } catch { return null; }
}
function saveWorld(w) {
  try { localStorage.setItem(WORLD_KEY, JSON.stringify(w)); } catch { /* Speicher voll/gesperrt */ }
}

// Match in die Chronik der Karriere (Bilanz, Rekorde). stats = Statistikzeile des Menschen oder null (Simulation).
const logMatch = (career, { opp, won, legs, stats = null, ev = '', round = '', friendly = false }) =>
  recordMatch(career, makeMatchRecord({ week: career.week, opp: opp.id, name: opp.name, won, legs, stats, ev, round, friendly, real: !!career.real }));

const legCount = (match) => { const l = [0, 0]; for (const r of match.legResults) l[r.winner]++; return l; };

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

function openTraining() {
  view?.destroy();
  const career = loadCareer();
  if (!career) return menu();

  let world = loadWorld();
  if (!world) world = createWorld({ seed: career.seed });
  if (!humanOf(world)) world = addHuman(world, career.player, 'DE');
  saveWorld(world);
  const ctl = {
    onStep: (c) => {
      // Anmeldung verfällt, wenn das Geld für Startgeld und Reise nicht mehr reicht
      const entry = world.entries[world.week];
      if (entry && !canAfford(finOf(c), entry)) world = enterEvent(world, world.week, null);
      const r = stepWithHuman(world, c);
      world = r.world; saveWorld(world);
      const career = bookEconomy(c, world, r);
      return { ...r, career };
    },
    onEnter: (week, evId) => { world = enterEvent(world, week, evId || null); saveWorld(world); return world; },
    onPlayWorld: (c) => startRealWorld(world, c),
  };
  view = new TrainingView(app, career, {
    world,
    ...ctl,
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
function scaleFor(career) {
  if (career.scale) return career.scale;
  if (!career.real || (career.real.test && !career.real.test.done)) return null;
  const w = world ?? loadWorld();
  if (!w) return null;
  const sc = makeScale(w, career.player.ratings, DEFAULT_SCALE);
  saveCareer({ ...career, scale: sc });
  return sc;
}

function realView(career, { opp, format, meta, match = null, feed = [], onFinished, solo = false }) {
  view?.destroy();
  const me = toMatchPlayer(career.player);
  const s = (Math.random() * 2 ** 31) >>> 0;
  view = new RealMatchView(app, {
    solo,
    match,
    feed,
    build: (first) => new RealMatch({ players: [me, opp], format, seed: s, firstThrower: first, solo }),
    oppName: opp.name,
    oppInfo: `Ø ${Math.round(((opp.ratings.scoring * 2 + opp.ratings.doubles) / 3))}${opp.tier ? ` · ${opp.tier}` : ''}`,
    formatText: formatText(format),
    meta,
    onFinished,
    onExit: openTraining,
  });
}

// Testphase: TEST_LEGS Legs 501 ohne Gegner; liefert die Startwerte (Average, Doppelquote)
function startRealTest(career) {
  const format = { setsToWin: 1, legsToWinSet: TEST_LEGS };
  realView(career, { solo: true, opp: GHOST, format, meta: { test: true, format }, onFinished: finishRealTest });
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
  realView(career, { opp, format, meta: { friendly: true, oppId, format }, onFinished: (m) => finishRealFriendly(m, oppId) });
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
  if (!offer || !opp) return openTraining();
  const format = scaleFormat(FORMATS[offer.format] ?? FORMATS.legs3, career.real.short);
  realView(career, { opp: scaleOpponent(toMatchPlayer(opp), scaleFor(career)), format, meta: { exhibition: true, offerId, oppId: opp.id, format }, onFinished: (m) => finishRealExhibition(m, offerId, opp) });
}

function finishRealExhibition(match, offerId, opp) {
  const career = loadCareer();
  if (!career?.real || !finOf(career).exhib?.some((o) => o.id === offerId)) return; // schon verbucht
  const won = match.winner === 0;
  const l = legCount(match);
  const fin = settleExhibition(finOf(career), offerId, { won });
  const booked = recordSession({ ...career, fin }, matchSession(career.week, humanStats(match), { won, opp: opp.id, friendly: true }));
  saveCareer(logMatch(booked, { opp: { id: opp.id, name: opp.name }, won, legs: [l[0], l[1]], stats: humanStats(match), ev: 'Exhibition', friendly: true }));
}

// Trainingsspiele: Zustand aus core/drills.js; beim Speichern wird eine Sitzung ins Real-Life-Protokoll geschrieben
function startDrill(key, state = null) {
  view?.destroy();
  view = new DrillView(app, {
    state: state ?? newDrill(key, { seed: (Math.random() * 2 ** 31) >>> 0 }),
    onExit: openTraining,
    onFinish: (st) => {
      const career = loadCareer();
      const session = career?.real ? drillSession(career.week, st) : null;
      if (session) saveCareer(recordSession(career, session));
      openTraining();
    },
  });
}

function loadDrillSaved() {
  try { const raw = localStorage.getItem(DRILL_SAVE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function startRealWorld(world, career) {
  const pm = pendingOf(world);
  if (!pm) return openTraining();
  const format = scaleFormat(pm.fmt, career.real.short);
  realView(career, { opp: scaleOpponent(toMatchPlayer(pm.opponent), scaleFor(career)), format, meta: { world: true, oppId: pm.opponent.id, format }, onFinished: (m) => finishRealWorld(m, pm.opponent.id) });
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
  const logged = recordSession(career, matchSession(career.week, humanStats(match), { won, opp: oppId }));
  const chron = logMatch(logged, { opp: r.last.opponent, won, legs: [legs[0], legs[1]], stats: humanStats(match), ev: r.last.tournament, round: r.last.round });
  saveCareer(bookEconomy(chron, r.world, r));
}

function loadRealSaved() {
  try { const raw = localStorage.getItem(REAL_SAVE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function resumeReal(saved) {
  const career = loadCareer();
  if (!career?.real) return menu();

  const m = RealMatch.fromJSON(saved.match);
  const meta = saved.meta ?? {};
  const opp = meta.world || meta.test || meta.exhibition ? m.players[1] : OPPONENTS.find((o) => o.id === meta.oppId) ?? m.players[1];
  realView(career, {
    opp: { ...m.players[1], tier: opp.tier }, format: m.format, meta, match: m, feed: saved.feed ?? [],
    solo: !!meta.test,
    onFinished: (mm) => (meta.test ? finishRealTest(mm) : meta.exhibition ? finishRealExhibition(mm, meta.offerId, { id: meta.oppId, name: m.players[1].name }) : meta.world ? finishRealWorld(mm, meta.oppId) : finishRealFriendly(mm, meta.oppId)),
  });
}

// ---- Spielstände im Menü ------------------------------------------------------------------------

function slotsCard(slots) {
  const rows = slots.map((s) => {
    const sm = s.summary;
    const info = sm ? `${sm.real ? 'Real-Life' : 'Alte Simulation (nicht mehr spielbar)'} · ${sm.age} Jahre · Woche ${sm.week}${sm.testing ? ' · Testphase offen' : ''}` : 'leer';
    return `<div class="slotrow ${s.active ? 'active' : ''}"><div><b>${esc(s.name)}</b>${s.active ? ' <span class="tag">aktiv</span>' : ''}<br><span class="muted small">${esc(info)}</span></div>
      <div class="actions">${s.active ? '' : `<button data-slot="open" data-id="${s.id}">Laden</button>`}<button data-slot="rename" data-id="${s.id}">Umbenennen</button><button data-slot="export" data-id="${s.id}">Export</button><button class="ghost" data-slot="delete" data-id="${s.id}">Löschen</button></div></div>`;
  }).join('');
  return `<div class="card"><b>Spielstände</b>${rows || '<p class="muted small">Noch keiner. Starte unten eine Karriere.</p>'}
    <label class="small">Spielstand importieren (Datei aus „Export“)<input id="import-file" type="file" accept=".json,application/json"></label>
    <p class="muted small">Alles liegt nur im Speicher dieses Browsers. Wenn du Browserdaten löschst oder das Gerät wechselst, ist es weg: exportiere deshalb ab und zu.</p></div>`;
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

function slotAction(action, id) {
  try {
    const cur = listSlots(localStorage).find((x) => x.id === id);
    if (action === 'open') { if (!cur?.summary?.real) { alert('Dieser Spielstand stammt aus der entfernten Simulation und lässt sich nur exportieren oder löschen.'); return; } activate(localStorage, id); openTraining(); return; }
    if (action === 'rename') {
      const name = prompt('Neuer Name', cur?.name ?? '');
      if (name !== null) renameSlot(localStorage, id, name);
    } else if (action === 'export') {
      const slug = (cur?.name ?? 'karriere').toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '') || 'karriere';
      download(`darts-${slug}-woche${cur?.summary?.week ?? 0}.json`, exportSlot(localStorage, id));
      return;
    } else if (action === 'delete') {
      if (!confirm(`„${cur?.name}“ endgültig löschen? Exportiere vorher, wenn du ihn behalten willst.`)) return;
      deleteSlot(localStorage, id);
    }
  } catch (e) { alert(e.message); }
  menu();
}

function importFile(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const res = importSlot(localStorage, String(r.result), { worldVersion: WORLD_VERSION });
      alert(res.droppedWorld ? 'Importiert. Die Welt stammt aus einer anderen Version und wird beim Laden neu aufgebaut; Karriere und Werte bleiben erhalten.' : 'Importiert.');
    } catch (e) { alert(e.message); }
    menu();
  };
  r.onerror = () => alert('Datei konnte nicht gelesen werden.');
  r.readAsText(file);
}

function menu() {
  view?.destroy();
  view = null;
  const realSaved = loadRealSaved();
  const drillSaved = loadCareer() ? loadDrillSaved() : null;
  const career = loadCareer();
  let slots = [];
  try { slots = listSlots(localStorage); } catch { /* Speicher gesperrt */ }
  app.innerHTML = `
    <main class="menu">
      <svg class="logo" viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dff8a"/><stop offset="1" stop-color="#ff2d6f"/></linearGradient></defs>
        <g class="spin"><circle cx="100" cy="100" r="92" fill="#0b0a16" stroke="url(#lg)" stroke-width="5"/>
        ${[...Array(20)].map((_, i) => `<path d="M100 100 L${(100 + 86 * Math.sin((i * 18 - 9) * Math.PI / 180)).toFixed(1)} ${(100 - 86 * Math.cos((i * 18 - 9) * Math.PI / 180)).toFixed(1)} A86 86 0 0 1 ${(100 + 86 * Math.sin((i * 18 + 9) * Math.PI / 180)).toFixed(1)} ${(100 - 86 * Math.cos((i * 18 + 9) * Math.PI / 180)).toFixed(1)} Z" fill="${i % 2 ? '#1a1830' : '#f1ead2'}" opacity="${i % 2 ? 1 : .92}"/>`).join('')}
        <circle cx="100" cy="100" r="86" fill="none" stroke="#ff2d6f" stroke-width="5" stroke-dasharray="27 27" opacity=".9"/><circle cx="100" cy="100" r="54" fill="none" stroke="#2dff8a" stroke-width="5" stroke-dasharray="17 17" opacity=".9"/></g>
        <circle cx="100" cy="100" r="13" fill="#12d6a0"/><circle cx="100" cy="100" r="6" fill="#ff2d6f"/></svg>
      <h1>Darts Manager</h1>
      <p class="sub">Deine Real-Life-Karriere: du wirfst echte Darts, die App führt Welt, Turniere und Gegner</p>
      ${career ? `<div class="card"><b>${esc(career.player.name)}</b><p class="muted">${Math.floor(career.player.age)} Jahre · Woche ${career.week}</p><button class="primary" id="career-go">Weiter</button></div>` : ''}
      ${drillSaved ? '<div class="card"><b>Laufendes Trainingsspiel</b><p class="muted">' + (CATALOG.find((x) => x.key === drillSaved.key)?.label ?? 'Übung') + '</p><button class="primary" id="resume-drill">Fortsetzen</button></div>' : ''}
      ${realSaved ? `<div class="card"><b>Laufendes Match</b><p class="muted">gegen ${esc(realSaved.match.players[1].name)}</p><button class="primary" id="resume-real">Fortsetzen</button></div>` : ''}
      ${slotsCard(slots)}
      <div class="card"><b>Neue Karriere</b>
        <label>Name<input id="real-name" value="Du" maxlength="24"></label>
        <label>Alter<input id="real-age" type="number" min="14" max="70" value="25"></label>
        <p class="muted small">Zum Start wirfst du 10 Legs ohne Gegner am echten Board; daraus ermittelt die App deinen Average und deine Doppelquote. Danach laufen Welt, Turniere und Gegner, du tippst deine Aufnahmen ein.</p>
        <button class="${career ? 'ghost' : 'primary'}" id="real-new">Karriere starten</button>
      </div>
    </main>`;
  app.querySelector('#career-go')?.addEventListener('click', openTraining);
  app.querySelector('#resume-drill')?.addEventListener('click', () => startDrill(drillSaved.key, drillSaved));
  app.querySelector('#resume-real')?.addEventListener('click', () => resumeReal(realSaved));
  app.querySelector('#real-new')?.addEventListener('click', () => {
    const name = app.querySelector('#real-name')?.value.trim() || 'Du';
    const age = Number(app.querySelector('#real-age')?.value) || 25;
    try { createSlot(localStorage, name); } catch (e) { alert(e.message); return; }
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
