import './styles.css';
import { Match, FORMATS } from './core/match.js';
import { OPPONENTS, START_LEVELS } from './core/opponents.js';
import { MatchView, SAVE_KEY } from './ui/match-ui.js';
import { esc } from './ui/dom.js';
import { TrainingView, CAREER_KEY } from './ui/career-ui.js';
import { rankTable } from './core/ranking.js';
import { finOf, settleWeek, canAfford } from './core/economy.js';
import { applyGear, gearOf } from './core/gear.js';
import { createWorld, stepWorld, addHuman, syncHuman, resolveHumanMatch, enterEvent, pendingOf, humanOf, WORLD_VERSION, HUMAN_ID } from './core/world.js';
import { createCareer, toMatchPlayer, applyMatchResult } from './core/player.js';
import { makeMatchRecord, recordMatch } from './core/history.js';
import { listSlots, createSlot, activate, deleteSlot, renameSlot, exportSlot, importSlot } from './core/saves.js';
import { RealMatch, createReal, applyReal, recordSession, matchSession, humanStats, scaleFormat, finishTest, GHOST, TEST_LEGS } from './core/reallife.js';
import { RealMatchView, REAL_SAVE_KEY, formatText } from './ui/real-ui.js';

const app = document.getElementById('app');
let view = null;

function loadCareer() {
  try {
    const raw = localStorage.getItem(CAREER_KEY);
    const c = raw ? JSON.parse(raw) : null;
    return c?.v === 1 ? c : null;
  } catch { return null; }
}
function saveCareer(c) {
  try { localStorage.setItem(CAREER_KEY, JSON.stringify(c)); } catch { /* Speicher voll/gesperrt */ }
}

// Match-Ergebnis in den Entwicklungsspieler buchen (Erschöpfung, Erfahrung)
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

function bookCareerMatch(match, human, opp) {
  const c = loadCareer();
  if (!c) return;
  const l = legCount(match);
  const booked = applyMatchResult(c, { legsPlayed: match.legResults.length, opponentRatings: opp.ratings, won: match.winner === human });
  saveCareer(logMatch(booked, { opp, won: match.winner === human, legs: [l[human], l[1 - human]], stats: match.stats[human], friendly: true }));
}

// Turnierspiele der Welt (Phase 4): Ergebnis in Karriere (Erschöpfung, Erfahrung) und Welt (Turnierbaum) buchen
function bookWorldResult(career, last) {
  if (career.real) return career; // Real-Life: Ermüdung/Erfahrung gibt es nicht, deine echten Würfe zählen
  return applyMatchResult(career, { legsPlayed: last.legsPlayed, opponentRatings: last.opponent.ratings, won: last.won });
}

// Spieler mit Ausrüstungszuschlägen: so tritt er im Match und in der Welt an
const withGear = (career) => (career.real ? career.player : applyGear(career.player, gearOf(career), career.seed));

function stepWithHuman(world, career) {
  return stepWorld(syncHuman(world, withGear(career)));
}

// Wochenabrechnung der Karriere (Preisgeld, Kosten, Sponsoren, Ruf) nach einer abgeschlossenen Welt-Woche
function bookEconomy(career, world, r) {
  if (r.pending) return career;
  const rank = rankTable(world.players, world.ledger, world.week, world.cards).find((x) => x.id === HUMAN_ID)?.rank ?? 480;
  const { fin } = settleWeek(finOf(career), { week: world.week - 1, rank, rows: r.events.filter((e) => e.human) });
  return { ...career, fin };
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
    onSimWorld: (c) => {
      const r = resolveHumanMatch(syncHuman(world, withGear(c)), 'simulate');
      world = r.world; saveWorld(world);
      const next = bookEconomy(logMatch(bookWorldResult(c, r.last), { opp: r.last.opponent, won: r.last.won, legs: [r.last.legsMe, r.last.legsOpp], ev: r.last.tournament, round: r.last.round }), world, r);
      saveCareer(next);
      return { career: next, world };
    },
    onPlayWorld: (c) => startWorldMatch(world, c),
  };
  view = new TrainingView(app, career, {
    world,
    ...ctl,
    onSave: saveCareer,
    onTest: (c) => startRealTest(c),
    onExit: menu,
    opponents: OPPONENTS,
    onPlay: (oppId, formatId, c) => startCareerMatch(oppId, formatId, c),
  });
}

// ---- Real-Life: eigene Aufnahmen eintippen, Gegner simuliert ---------------------------------------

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
  saveCareer({ ...next, real: finishTest(next.real) });
}

// Freundschaftsspiel: zählt für deine Werte, nicht für die Rangliste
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

function startRealWorld(world, career) {
  const pm = pendingOf(world);
  if (!pm) return openTraining();
  const format = scaleFormat(pm.fmt, career.real.short);
  realView(career, { opp: toMatchPlayer(pm.opponent), format, meta: { world: true, oppId: pm.opponent.id, format }, onFinished: (m) => finishRealWorld(m, pm.opponent.id) });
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
  const chron = logMatch(bookWorldResult(logged, r.last), { opp: r.last.opponent, won, legs: [legs[0], legs[1]], stats: humanStats(match), ev: r.last.tournament, round: r.last.round });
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
  const opp = meta.world || meta.test ? m.players[1] : OPPONENTS.find((o) => o.id === meta.oppId) ?? m.players[1];
  realView(career, {
    opp: { ...m.players[1], tier: opp.tier }, format: m.format, meta, match: m, feed: saved.feed ?? [],
    solo: !!meta.test,
    onFinished: (mm) => (meta.test ? finishRealTest(mm) : meta.world ? finishRealWorld(mm, meta.oppId) : finishRealFriendly(mm, meta.oppId)),
  });
}

function startCareerMatch(oppId, formatId, career) {
  if (career.real) return startRealFriendly(oppId, formatId, career);
  const opp = OPPONENTS.find((o) => o.id === oppId) ?? OPPONENTS[1];
  const s = (Math.random() * 2 ** 31) >>> 0;
  const match = new Match({ players: [toMatchPlayer(withGear(career)), opp], format: FORMATS[formatId] ?? FORMATS.legs5, seed: s, firstThrower: s % 2 });
  view?.destroy();
  view = new MatchView(app, match, {
    human: 0,
    meta: { career: true, oppId },
    onFinished: (m, h) => bookCareerMatch(m, h, opp),
    onExit: openTraining,
    onRematch: openTraining,
  });
}

// Offenes Turnierspiel im Matchbildschirm; das Ergebnis geht in den Turnierbaum der Welt
function startWorldMatch(world, career) {
  if (career.real) return startRealWorld(world, career);
  const pm = pendingOf(world);
  if (!pm) return openTraining();
  const s = (Math.random() * 2 ** 31) >>> 0;
  const match = new Match({ players: [toMatchPlayer(withGear(career)), toMatchPlayer(pm.opponent)], format: pm.fmt, seed: s, firstThrower: s % 2 });
  view?.destroy();
  view = new MatchView(app, match, {
    human: 0,
    meta: { career: true, world: true, oppId: pm.opponent.id },
    onFinished: (m, h) => finishWorldMatch(m, h, pm.opponent.id),
    onExit: openTraining,
    onRematch: openTraining,
  });
}

function finishWorldMatch(match, human, oppId) {
  const career = loadCareer();
  const world = loadWorld();
  const pm = world && pendingOf(world);
  if (!career || !pm || pm.opponent.id !== oppId) return; // schon verbucht (z. B. nach Neuladen)
  const legs = [0, 0];
  for (const r of match.legResults) legs[r.winner]++;
  const won = match.winner === human;
  const r = resolveHumanMatch(syncHuman(world, withGear(career)), {
    winner: won ? HUMAN_ID : oppId,
    legs: [legs[human], legs[1 - human]],
    sets: [match.sets[human], match.sets[1 - human]],
  });
  saveWorld(r.world);
  const logged = logMatch(bookWorldResult(career, r.last), { opp: r.last.opponent, won, legs: [legs[human], legs[1 - human]], stats: match.stats[human], ev: r.last.tournament, round: r.last.round });
  saveCareer(bookEconomy(logged, r.world, r));
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function startMatch({ oppId, levelId, formatId, seed }) {
  const opp = OPPONENTS.find((o) => o.id === oppId) ?? OPPONENTS[1];
  const lvl = START_LEVELS.find((l) => l.id === levelId) ?? START_LEVELS[0];
  const me = { id: 'me', name: 'Du', ratings: lvl.ratings, style: { scoringTarget: 20, favDouble: 16, aggression: 0.7 } };
  const s = seed ?? (Math.random() * 2 ** 31) >>> 0;
  const match = new Match({ players: [me, opp], format: FORMATS[formatId], seed: s, firstThrower: s % 2 });
  view = new MatchView(app, match, {
    human: 0,
    onExit: menu,
    onRematch: () => startMatch({ oppId, levelId, formatId }),
  });
}

function resume(saved) {
  const match = Match.fromJSON(saved.match);
  const career = saved.meta?.career;
  if (career && saved.meta.world) {
    view = new MatchView(app, match, { human: saved.human, meta: saved.meta, onExit: openTraining, onRematch: openTraining, onFinished: (m, h) => finishWorldMatch(m, h, saved.meta.oppId) });
    return;
  }
  const opp = career ? OPPONENTS.find((o) => o.id === saved.meta.oppId) : null;
  const back = career && opp ? openTraining : menu;
  view = new MatchView(app, match, {
    human: saved.human, meta: saved.meta ?? null, onExit: back, onRematch: back,
    onFinished: career && opp ? (m, h) => bookCareerMatch(m, h, opp) : undefined,
  });
}

// ---- Spielstände im Menü ------------------------------------------------------------------------

function slotsCard(slots) {
  const rows = slots.map((s) => {
    const sm = s.summary;
    const info = sm ? `${sm.real ? 'Real-Life' : 'Simuliert'} · ${sm.age} Jahre · Woche ${sm.week}${sm.testing ? ' · Testphase offen' : ''}` : 'leer';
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
    if (action === 'open') { activate(localStorage, id); openTraining(); return; }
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
  const saved = loadSaved();
  const realSaved = loadRealSaved();
  const career = loadCareer();
  let slots = [];
  try { slots = listSlots(localStorage); } catch { /* Speicher gesperrt */ }
  app.innerHTML = `
    <main class="menu">
      <h1>Darts Manager</h1>
      <p class="sub">Karriere, Turniere, Welt – simuliert oder mit echten Darts</p>
      <div class="card"><b>Karriere (Entwicklung)</b>
        ${career ? `<p class="muted">${esc(career.player.name)} · ${Math.floor(career.player.age)} Jahre · Woche ${career.week}</p><button class="primary" id="career-go">Weiter</button>` : ''}
        <label>Name<input id="career-name" value="${career ? '' : 'Du'}" placeholder="Du" maxlength="24"></label>
        <label>Talent<select id="career-arch"><option value="random">Zufällig (selten Wunderkind)</option><option value="normal">Normales Talent (Start mit 18)</option><option value="prodigy">Wunderkind (Start mit 17, schon Spitze)</option></select></label>
        <button class="${career ? 'ghost' : 'primary'}" id="career-new">${career ? 'Neue Karriere starten' : 'Karriere starten'}</button>
      </div>
      ${slotsCard(slots)}
      ${realSaved ? `<div class="card"><b>Laufendes Real-Life-Match</b><p class="muted">gegen ${esc(realSaved.match.players[1].name)}</p><button class="primary" id="resume-real">Fortsetzen</button></div>` : ''}
      <div class="card"><b>Real-Life-Karriere (du wirfst echte Darts)</b>
        ${career?.real ? '<p class="muted">Deine laufende Karriere ist eine Real-Life-Karriere.</p>' : ''}
        <label>Name<input id="real-name" value="Du" maxlength="24"></label>
        <label>Alter<input id="real-age" type="number" min="14" max="70" value="25"></label>
        <p class="muted small">Zum Start wirfst du 10 Legs ohne Gegner am echten Board; daraus ermittelt die App deinen Average und deine Doppelquote. Danach laufen Welt, Turniere und Gegner wie gewohnt, du tippst deine Aufnahmen ein.</p>
        <button class="${career?.real ? 'ghost' : 'primary'}" id="real-new">Real-Life-Karriere starten</button>
      </div>
      ${saved ? `<div class="card"><b>Laufendes Match</b><p class="muted">${esc(saved.match.players[0].name)} gegen ${esc(saved.match.players[1].name)}</p><button class="primary" id="resume">Fortsetzen</button></div>` : ''}
      <form class="card" id="setup">
        <label>Dein Niveau
          <select name="level">${START_LEVELS.map((l) => `<option value="${l.id}">${esc(l.label)}</option>`).join('')}</select></label>
        <label>Gegner
          <select name="opp">${OPPONENTS.map((o) => `<option value="${o.id}">${esc(o.name)} · ${esc(o.tier)}</option>`).join('')}</select></label>
        <label>Format
          <select name="format">${Object.entries(FORMATS).map(([k, f]) => `<option value="${k}">${esc(f.label)}</option>`).join('')}</select></label>
        <button class="primary" type="submit">Match starten</button>
      </form>
    </main>`;
  app.querySelector('#resume')?.addEventListener('click', () => resume(saved));
  app.querySelector('#career-go')?.addEventListener('click', openTraining);
  app.querySelector('#resume-real')?.addEventListener('click', () => resumeReal(realSaved));
  app.querySelector('#real-new')?.addEventListener('click', () => {
    const num = (id, d) => Number(app.querySelector(id)?.value) || d;
    const real = createReal({ test: true });
    const base = createCareer({ name: app.querySelector('#real-name')?.value.trim() || 'Du', seed: (Math.random() * 2 ** 31) >>> 0, archetype: 'normal', age: num('#real-age', 25) });
    // Nur Scoring und Doppel sind relevant; die übrigen Werte stehen neutral (wirken nur bei „Simulieren“)
    const player = applyReal({ ...base.player, ratings: { ...base.player.ratings, consistency: 50, mental: 50, stamina: 50 } }, real, 0);
    try { createSlot(localStorage, base.player.name); } catch (e) { alert(e.message); return; }
    saveCareer({ ...base, player, real });
    openTraining();
  });
  app.querySelector('#career-new')?.addEventListener('click', () => {
    const name = app.querySelector('#career-name')?.value.trim() || 'Du';
    try { createSlot(localStorage, name); } catch (e) { alert(e.message); return; } // neue Karriere = neuer Spielstand mit neuer Welt
    saveCareer(createCareer({ name, seed: (Math.random() * 2 ** 31) >>> 0, archetype: app.querySelector('#career-arch')?.value ?? 'random' }));
    openTraining();
  });
  app.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => slotAction(b.dataset.slot, b.dataset.id)));
  app.querySelector('#import-file')?.addEventListener('change', (e) => importFile(e.target.files?.[0]));
  app.querySelector('#setup').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    startMatch({ oppId: f.get('opp'), levelId: f.get('level'), formatId: f.get('format') });
  });
}

menu();

// Browser bitten, den Speicher nicht von selbst zu räumen (Spielstände!)
navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
