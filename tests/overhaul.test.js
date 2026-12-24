import { describe, it, expect } from 'vitest';
import { weekNo, weekTag } from '../src/core/gamecal.js';
import { mainEvent } from '../src/ui/career-ui.js';
import { createWorld, addHuman, stepWorld } from '../src/core/world.js';
import { createRealCareer } from '../src/core/reallife.js';
import { KEYS, listSlots, exportSlot, importSlot, activate } from '../src/core/saves.js';

describe('Wochenanzeige', () => {
  it('zählt ab 1 und beginnt je Saison neu', () => {
    expect([0, 51, 52, 60].map(weekNo)).toEqual([1, 52, 1, 9]);
    expect([0, 51, 52].map(weekTag)).toEqual(['W1', 'W52', 'S2·W1']);
  });
});

describe('Hauptturnier einer Woche', () => {
  const ev = (id, tier, x = {}) => ({ id, ev: { tier }, ok: false, entered: false, ...x });
  it('angemeldet vor spielbar vor höchster Stufe', () => {
    const pro = ev('pro', 2); const q = ev('qschool', 1, { ok: true }); const am = ev('amateur', 0, { ok: true });
    expect(mainEvent([pro, q, am]).id).toBe('qschool');
    expect(mainEvent([pro, q, { ...am, entered: true }]).id).toBe('amateur');
    expect(mainEvent([am, pro].map((e) => ({ ...e, ok: false }))).id).toBe('pro');
    expect(mainEvent([])).toBeUndefined();
  });
});

describe('Neue Welt für eine laufende Karriere', () => {
  it('startet in der Woche der Karriere, mit gefüllter Rangliste und läuft weiter', () => {
    const c = createRealCareer({ seed: 3 });
    const w = addHuman(createWorld({ seed: 3, week: 60 }), c.player);
    expect(w.week).toBe(60);
    expect(w.ledger).toHaveLength(104);
    expect(Math.max(...w.ledger.map((e) => e.week))).toBe(59);
    expect(stepWorld(w).world.week).toBe(61);
  });
});

describe('Export mit laufender Übung', () => {
  it('nimmt die angefangene Übung mit', () => {
    const m = new Map();
    const s = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
    s.setItem(KEYS.career, JSON.stringify(createRealCareer({ name: 'A' })));
    s.setItem(KEYS.drill, JSON.stringify({ id: 'atc', key: 'atc', params: {}, entries: [1, 0] }));
    const { id } = importSlot(s, exportSlot(s, listSlots(s)[0].id));
    s.removeItem(KEYS.drill);
    activate(s, id);
    expect(JSON.parse(s.getItem(KEYS.drill)).entries).toEqual([1, 0]);
  });
});
