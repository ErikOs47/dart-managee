import './styles.css';
import { Match, FORMATS } from './core/match.js';
import { OPPONENTS, START_LEVELS } from './core/opponents.js';
import { MatchView, SAVE_KEY } from './ui/match-ui.js';
import { esc } from './ui/dom.js';

const app = document.getElementById('app');
let view = null;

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
  view = new MatchView(app, match, { human: saved.human, onExit: menu, onRematch: menu });
}

function menu() {
  view?.destroy();
  view = null;
  const saved = loadSaved();
  app.innerHTML = `
    <main class="menu">
      <h1>Darts Manager</h1>
      <p class="sub">Phase 1 · 501-Matchengine · Karriere folgt</p>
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
  app.querySelector('#setup').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    startMatch({ oppId: f.get('opp'), levelId: f.get('level'), formatId: f.get('format') });
  });
}

menu();
