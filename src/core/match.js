// Matchengine für ein Einzelspiel x01 (Standard 501) mit Double-Out, Legs und Sets.
// Rein logisch: kein DOM, kein Netz. Der Zustand ist über toJSON()/fromJSON() speicherbar,
// inklusive Zufallszustand – ein geladenes Match würfelt exakt weiter wie das Original.
import { createRng } from './rng.js';
import { evaluateDart } from './rules.js';
import { hitAt } from './board.js';
import { sampleThrow } from './throw.js';
import { canCheckout } from './checkout.js';
import { computeStats } from './stats.js';
import { isDecidingSet, setWon, normalizeFormat } from './format.js';

export const FORMATS = {
  legs3: { label: 'Erster auf 3 Legs', setsToWin: 1, legsToWinSet: 3 },
  legs5: { label: 'Erster auf 5 Legs', setsToWin: 1, legsToWinSet: 5 },
  sets2: { label: '2 Gewinnsätze (Sätze zu 3 Legs)', setsToWin: 2, legsToWinSet: 3 },
  sets3: { label: '3 Gewinnsätze (Sätze zu 3 Legs)', setsToWin: 3, legsToWinSet: 3 },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Match {
  /**
   * players: [{ id, name, ratings:{scoring,doubles,consistency,mental,stamina}, style?, energy? (0–100) }, …] genau 2
   * format: { setsToWin, legsToWinSet }
   */
  constructor({ players, format, seed = 1, firstThrower = 0, startScore = 501 }) {
    if (players.length !== 2) throw new Error('Ein Match braucht genau zwei Spieler');
    this.players = players;
    this.format = normalizeFormat(format);
    this.startScore = startScore;
    this.firstThrower = firstThrower;
    this.rng = createRng(seed);
    // Tagesform: Fähigkeitspunkte, schwankt stärker bei geringer Konstanz
    // + Formkurve (player.formTrend): gute/schlechte Phase aus den Wochen vor dem Match
    this.forms = players.map((p) => this.rng.gauss() * (2 + 8 * (1 - p.ratings.consistency / 100)) + (p.formTrend ?? 0));
    this.sets = [0, 0];
    this.legs = [0, 0]; // Legs im laufenden Satz
    this.setIndex = 0;
    this.legNumber = 0; // fortlaufend über das ganze Match
    this.turns = []; // abgeschlossene Aufnahmen
    this.legResults = []; // [{ set, legNumber, winner }]
    this.finished = false;
    this.winner = null;
    this.lastTurn = null;
    this.lastEvent = null;
    this._startLeg();
  }

  // ---- Zustand --------------------------------------------------------------

  get current() { return this.turn.player; }
  get dartsLeft() { return 3 - this.turn.darts.length; }
  get stats() { return computeStats(this.turns, 2); }

  /** Aufnahmen inklusive der laufenden (für Anzeige des Zwischenstands). */
  get statsLive() {
    const live = this.turn.darts.length ? [...this.turns, this._snapshotTurn()] : this.turns;
    return computeStats(live, 2);
  }

  _legStarter() {
    const setStarter = (this.firstThrower + this.setIndex) % 2;
    return (setStarter + this.legs[0] + this.legs[1]) % 2;
  }

  _startLeg() {
    this.remaining = [this.startScore, this.startScore];
    this._startTurn(this._legStarter());
  }

  _startTurn(player) {
    this.turn = { player, start: this.remaining[player], darts: [] };
  }

  _snapshotTurn(bust = false, checkout = false) {
    const darts = this.turn.darts;
    return {
      player: this.turn.player,
      set: this.setIndex,
      legNumber: this.legNumber,
      legStart: this.startScore,
      start: this.turn.start,
      darts: darts.slice(),
      bust,
      checkout,
      score: bust ? 0 : darts.reduce((a, d) => a + d.hit.score, 0),
    };
  }

  // ---- Druck und Erschöpfung -----------------------------------------------

  /** Druck 0–1 für Spieler p in der aktuellen Lage. */
  pressureFor(p) {
    const o = 1 - p;
    const left = p === this.current ? this.dartsLeft : 3;
    const { setsToWin } = this.format;
    const deciding = isDecidingSet(this.sets, this.format);
    const winsSet = setWon(this.legs[p] + 1, this.legs[o], this.format, deciding);
    const winsMatch = winsSet && this.sets[p] + 1 === setsToWin;
    const oppSet = setWon(this.legs[o] + 1, this.legs[p], this.format, deciding);
    const oppMatch = oppSet && this.sets[o] + 1 === setsToWin;

    // Lage im Match (wirkt voll erst in der Endphase des Legs)
    let structural = winsMatch ? 0.3 : winsSet ? 0.15 : 0;
    structural += oppMatch ? 0.2 : oppSet ? 0.08 : 0;
    if (winsMatch && oppMatch) structural += 0.1; // entscheidendes Leg
    const endPhase = this.remaining[p] <= 170 ? 1 : 0.35;

    let pressure = structural * endPhase;
    if (canCheckout(this.remaining[p], left)) pressure += 0.25; // Finish in Reichweite
    if (canCheckout(this.remaining[o], 3)) pressure += 0.08; // Gegner kann beenden
    return clamp(pressure, 0, 1);
  }

  /** Abzug durch Müdigkeit: lange Matches bei geringer Ausdauer, schlechte Frische vor dem Match. */
  fatigueFor(p) {
    const pl = this.players[p];
    const longMatch = Math.min(12, (1 - pl.ratings.stamina / 100) * 0.6 * this.legNumber) * (pl.wear ?? 1);
    const tired = (100 - (pl.energy ?? 100)) * 0.12;
    return longMatch + tired;
  }

  contextFor(p) {
    return { form: this.forms[p], pressure: this.pressureFor(p), pressureFactor: this.players[p].pressureFactor ?? 1, fatigue: this.fatigueFor(p) };
  }

  // ---- Würfe ---------------------------------------------------------------

  /** Der aktuelle Spieler wirft auf den Zielpunkt; das Wurfmodell bestimmt den Treffer. */
  throwAt(aim) {
    if (this.finished) throw new Error('Das Match ist beendet');
    const p = this.current;
    const t = sampleThrow(this.players[p], aim, this.contextFor(p), this.rng);
    return this.registerDart({ aim, x: t.x, y: t.y, hit: t.hit, model: t.model });
  }

  /** Regelwerk für einen bereits entschiedenen Treffer (auch für Tests mit festen Treffern). */
  registerDart(dart) {
    if (this.finished) throw new Error('Das Match ist beendet');
    const p = this.current;
    const before = this.remaining[p];
    const ev = evaluateDart(before, dart.hit);
    const rec = { ...dart, before, after: ev.after, bust: ev.bust, checkout: ev.checkout, reason: ev.reason };
    this.turn.darts.push(rec);
    if (!ev.bust) this.remaining[p] = ev.after;

    const event = {
      player: p, dart: rec, turnEnded: false, turn: null,
      legWon: false, setWon: false, matchWon: false,
    };

    if (ev.bust) {
      this.remaining[p] = this.turn.start; // Rest vor der Aufnahme
      this._endTurn(event, true, false);
    } else if (ev.checkout) {
      this._endTurn(event, false, true);
      this._finishLeg(event, p);
    } else if (this.turn.darts.length === 3) {
      this._endTurn(event, false, false);
    }
    this.lastEvent = event;
    return event;
  }

  _endTurn(event, bust, checkout) {
    const record = this._snapshotTurn(bust, checkout);
    this.turns.push(record);
    this.lastTurn = record;
    event.turnEnded = true;
    event.turn = record;
    if (!checkout) this._startTurn(1 - record.player);
  }

  _finishLeg(event, p) {
    event.legWon = true;
    this.legResults.push({ set: this.setIndex, legNumber: this.legNumber, winner: p });
    this.legNumber++;
    this.legs[p]++;
    if (setWon(this.legs[p], this.legs[1 - p], this.format, isDecidingSet(this.sets, this.format))) {
      event.setWon = true;
      this.sets[p]++;
      if (this.sets[p] === this.format.setsToWin) {
        event.matchWon = true;
        this.finished = true;
        this.winner = p;
        this.turn = { player: p, start: 0, darts: [] };
        return;
      }
      this.setIndex++;
      this.legs = [0, 0];
    }
    this._startLeg();
  }

  // ---- Speichern -------------------------------------------------------------

  toJSON() {
    return {
      v: 1,
      players: this.players,
      format: this.format,
      startScore: this.startScore,
      firstThrower: this.firstThrower,
      rng: this.rng.state(),
      forms: this.forms,
      sets: this.sets,
      legs: this.legs,
      setIndex: this.setIndex,
      legNumber: this.legNumber,
      remaining: this.remaining,
      turn: this.turn,
      turns: this.turns,
      legResults: this.legResults,
      finished: this.finished,
      winner: this.winner,
    };
  }

  static fromJSON(d) {
    const m = Object.create(Match.prototype);
    m.players = d.players;
    m.format = d.format;
    m.startScore = d.startScore;
    m.firstThrower = d.firstThrower;
    m.rng = createRng(d.rng);
    m.forms = d.forms;
    m.sets = d.sets;
    m.legs = d.legs;
    m.setIndex = d.setIndex;
    m.legNumber = d.legNumber;
    m.remaining = d.remaining;
    m.turn = d.turn;
    m.turns = d.turns;
    m.legResults = d.legResults;
    m.finished = d.finished;
    m.winner = d.winner;
    m.lastTurn = d.turns.at(-1) ?? null;
    m.lastEvent = null;
    return m;
  }
}

/** Treffer-Objekt zu einem Punkt (Hilfe für Tests/Skripte). */
export function hitFromPoint(x, y) {
  return { x, y, hit: hitAt(x, y) };
}
