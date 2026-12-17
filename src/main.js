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

function bookCareerMatch(match, human, opp) {
  const c = loadCareer();
  if (!c) return;
  saveCareer(applyMatchResult(c, { legsPlayed: match.legResults.length, opponentRatings: opp.ratings, won: match.winner === human }));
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

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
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
      const next = bookEconomy(bookWorldResult(c, r.last), world, r);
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
  saveCareer(recordSession(career, matchSession(career.week, humanStats(match), { won: match.winner === 0, opp: oppId, friendly: true })));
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
  saveCareer(bookEconomy(bookWorldResult(logged, r.last), r.world, r));
}

function loadRealSaved() {
  try { const raw = localStorage.getItem(REAL_SAVE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function resumeReal(saved) {
  const career = loadCareer();
  if (!career?.real) return menu();

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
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
  saveCareer(bookEconomy(bookWorldResult(career, r.last), r.world, r));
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

function menu() {
  view?.destroy();
  view = null;
  const saved = loadSaved();
  const realSaved = loadRealSaved();
  const career = loadCareer();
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
    if (career && !confirm('Die laufende Karriere wird überschrieben. Fortfahren?')) return;
    const num = (id, d) => Number(app.querySelector(id)?.value) || d;
    const real = createReal({ test: true });
    const base = createCareer({ name: app.querySelector('#real-name')?.value.trim() || 'Du', seed: (Math.random() * 2 ** 31) >>> 0, archetype: 'normal', age: num('#real-age', 25) });
    // Nur Scoring und Doppel sind relevant; die übrigen Werte stehen neutral (wirken nur bei „Simulieren“)
    const player = applyReal({ ...base.player, ratings: { ...base.player.ratings, consistency: 50, mental: 50, stamina: 50 } }, real, 0);
    localStorage.removeItem(WORLD_KEY);
    localStorage.removeItem(REAL_SAVE_KEY);
    saveCareer({ ...base, player, real });
    openTraining();
  });
  app.querySelector('#career-new')?.addEventListener('click', () => {
    if (career && !confirm('Die laufende Karriere wird überschrieben. Fortfahren?')) return;
    const name = app.querySelector('#career-name')?.value.trim() || 'Du';
    localStorage.removeItem(WORLD_KEY); // neue Karriere = neue Welt
    saveCareer(createCareer({ name, seed: (Math.random() * 2 ** 31) >>> 0, archetype: app.querySelector('#career-arch')?.value ?? 'random' }));
    openTraining();
  });
  app.querySelector('#setup').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    startMatch({ oppId: f.get('opp'), levelId: f.get('level'), formatId: f.get('format') });
  });
}

menu();

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
