import { describe, it, expect } from 'vitest';
import { KEYS, listSlots, createSlot, activate, deleteSlot, renameSlot, exportSlot, importSlot, readIndex } from '../src/core/saves.js';
import { createRealCareer } from '../src/core/reallife.js';

const memStore = (limit = Infinity) => {
  const m = new Map();
  const st = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if ([...m.values()].reduce((a, x) => a + x.length, 0) + v.length > st.limit) throw new Error('quota'); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    keys: () => [...m.keys()],
    limit,
  };
  return st;
};
const put = (store, name, seed = 1, extra = {}) => {
  const c = createRealCareer({ name, seed });
  store.setItem(KEYS.career, JSON.stringify({ ...c, ...extra }));
  store.setItem(KEYS.world, JSON.stringify({ v: 2, marker: name }));
};
const active = (store) => JSON.parse(store.getItem(KEYS.career)).player.name;

describe('Spielstände', () => {
  it('übernimmt einen Altbestand ohne Verzeichnis als ersten Spielstand', () => {
    const s = memStore();
    put(s, 'Alt');
    const l = listSlots(s);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ name: 'Alt', active: true });
    expect(l[0].summary).toMatchObject({ name: 'Alt', real: true });
  });

  it('neuer Spielstand sichert den alten, Wechsel stellt ihn samt Welt wieder her', () => {
    const s = memStore();
    put(s, 'Eins');
    const a = listSlots(s)[0].id;
    const b = createSlot(s, 'Zwei');
    expect(s.getItem(KEYS.career)).toBeNull();
    put(s, 'Zwei', 2);
    expect(listSlots(s)).toHaveLength(2);
    expect(listSlots(s).find((x) => x.active).id).toBe(b);
    activate(s, a);
    expect(active(s)).toBe('Eins');
    expect(JSON.parse(s.getItem(KEYS.world)).marker).toBe('Eins');
    activate(s, b);
    expect(active(s)).toBe('Zwei');
    expect(JSON.parse(s.getItem(KEYS.world)).marker).toBe('Zwei');
  });

  it('Real-Match wird je Spielstand mitgeführt', () => {
    const s = memStore();
    put(s, 'Eins');
    s.setItem(KEYS.real, '{"match":1}');
    const a = listSlots(s)[0].id;
    createSlot(s, 'Zwei');
    expect(s.getItem(KEYS.real)).toBeNull();
    put(s, 'Zwei');
    activate(s, a);
    expect(s.getItem(KEYS.real)).toBe('{"match":1}');
  });

  it('Umbenennen und Löschen; Löschen des aktiven aktiviert einen anderen', () => {
    const s = memStore();
    put(s, 'Eins');
    const a = listSlots(s)[0].id;
    createSlot(s, 'Zwei');
    put(s, 'Zwei');
    const b = listSlots(s).find((x) => x.active).id;
    renameSlot(s, a, '  Karriere A  ');
    expect(listSlots(s).find((x) => x.id === a).name).toBe('Karriere A');
    deleteSlot(s, b);
    expect(listSlots(s)).toHaveLength(1);
    expect(active(s)).toBe('Eins');
    deleteSlot(s, a);
    expect(listSlots(s)).toHaveLength(0);
    expect(s.getItem(KEYS.career)).toBeNull();
    expect(s.keys().filter((k) => k.startsWith('darts:slot:'))).toEqual([]);
  });

  it('Export und Import führen zum selben Spielstand; Welt anderer Version wird verworfen', () => {
    const s = memStore();
    put(s, 'Echt');
    const id = listSlots(s)[0].id;
    const text = exportSlot(s, id);
    const t = memStore();
    const r = importSlot(t, text, { worldVersion: 2 });
    expect(r.droppedWorld).toBe(false);
    activate(t, r.id);
    expect(active(t)).toBe('Echt');
    expect(JSON.parse(t.getItem(KEYS.world)).marker).toBe('Echt');
    const u = memStore();
    const r2 = importSlot(u, text, { worldVersion: 3 });
    expect(r2.droppedWorld).toBe(true);
    activate(u, r2.id);
    expect(u.getItem(KEYS.world)).toBeNull();
  });

  it('Import lehnt Fremdes, Beschädigtes und Neueres ab', () => {
    const s = memStore();
    expect(() => importSlot(s, 'kein json')).toThrow(/keine Darts-Manager-Datei/);
    expect(() => importSlot(s, JSON.stringify({ app: 'anderes', data: {} }))).toThrow();
    expect(() => importSlot(s, JSON.stringify({ app: 'darts-manager', format: 1, data: { career: { v: 1 } } }))).toThrow(/beschädigt/);
    expect(() => importSlot(s, JSON.stringify({ app: 'darts-manager', format: 99, data: {} }))).toThrow(/neueren/);
    expect(() => importSlot(s, 'x'.repeat(9 * 1024 * 1024))).toThrow(/zu groß/);
    expect(readIndex(s).slots).toHaveLength(0);
  });

  it('volle Ablage meldet einen verständlichen Fehler', () => {
    const s = memStore();
    put(s, 'Eins');
    s.limit = 100; // voll: der Block der alten Karriere passt nicht mehr hinein
    expect(() => createSlot(s, 'Zwei')).toThrow(/Speicher voll/);
  });
});
