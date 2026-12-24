// Spielstände: mehrere Karrieren, Export/Import. Reine Logik über eine localStorage-ähnliche Schnittstelle.
//
// Aufbau: Die aktive Karriere liegt wie bisher unter den festen Schlüsseln (career, world, realmatch), so bleibt der
// restliche Code unverändert. Inaktive Karrieren liegen als ein Block unter `darts:slot:<id>`; `darts:slots` ist
// das Verzeichnis. Wechseln = aktive Schlüssel in den Block der alten Karriere sichern, den Block der neuen einspielen.

export const KEYS = { career: 'darts:career', world: 'darts:world', real: 'darts:realmatch', drill: 'darts:drill' };
const INDEX = 'darts:slots';
const blobKey = (id) => `darts:slot:${id}`;
export const EXPORT_APP = 'darts-manager';
export const EXPORT_FORMAT = 1;
const MAX_IMPORT = 8 * 1024 * 1024;

const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

function write(store, key, value) {
  try { store.setItem(key, value); } catch (e) { throw new Error('Speicher voll oder gesperrt: bitte alte Spielstände löschen oder exportieren.'); }
}

export function readIndex(store) {
  const i = parse(store.getItem(INDEX));
  return i && Array.isArray(i.slots) ? i : { active: null, slots: [] };
}
const writeIndex = (store, idx) => write(store, INDEX, JSON.stringify(idx));

const newId = () => `s${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

/** Kurzinfo zu einer Karriere (für die Liste). */
export function summarize(career) {
  if (!career?.player) return null;
  return { name: career.player.name, age: Math.floor(career.player.age), week: career.week ?? 0, real: !!career.real, cash: Math.round(career.fin?.cash ?? 0), testing: !!(career.real?.test && !career.real.test.done) };
}

/** Verzeichnis mit dem aktiven Stand abgleichen; übernimmt einen Altbestand ohne Verzeichnis als ersten Spielstand. */
export function syncActive(store) {
  const idx = readIndex(store);
  const careerRaw = store.getItem(KEYS.career);
  const career = parse(careerRaw);
  if (!career) return idx;
  let slot = idx.slots.find((s) => s.id === idx.active);
  if (!slot) {
    slot = { id: newId(), name: career.player?.name ?? 'Karriere', created: Date.now(), updated: Date.now() };
    idx.slots.push(slot);
    idx.active = slot.id;
  }
  slot.summary = summarize(career);
  slot.updated = Date.now();
  writeIndex(store, idx);
  return idx;
}

export function listSlots(store) {
  const idx = syncActive(store);
  return idx.slots.map((s) => ({ ...s, active: s.id === idx.active })).sort((a, b) => b.updated - a.updated);
}

const readActive = (store) => ({ career: store.getItem(KEYS.career), world: store.getItem(KEYS.world), real: store.getItem(KEYS.real), drill: store.getItem(KEYS.drill) });
function clearActive(store) { for (const k of Object.values(KEYS)) store.removeItem(k); }
function putActive(store, blob) {
  clearActive(store);
  for (const [name, key] of Object.entries(KEYS)) if (blob[name]) write(store, key, blob[name]);
}

/** Aktive Karriere in ihren Block sichern. */
function stash(store, idx) {
  if (!idx.active || !store.getItem(KEYS.career)) return;
  write(store, blobKey(idx.active), JSON.stringify(readActive(store)));
}

/** Karriere `id` aktivieren (die bisher aktive wird gesichert). */
export function activate(store, id) {
  const idx = syncActive(store);
  if (idx.active === id) return;
  const slot = idx.slots.find((s) => s.id === id);
  const blob = parse(store.getItem(blobKey(id)));
  if (!slot || !blob) throw new Error('Spielstand nicht gefunden');
  stash(store, idx);
  putActive(store, blob);
  store.removeItem(blobKey(id));
  idx.active = id;
  slot.updated = Date.now();
  writeIndex(store, idx);
}

/** Leeren Spielstand anlegen und aktivieren; der Aufrufer speichert danach die neue Karriere in den aktiven Schlüsseln. */
export function createSlot(store, name = 'Karriere') {
  const idx = syncActive(store);
  stash(store, idx);
  clearActive(store);
  const slot = { id: newId(), name, created: Date.now(), updated: Date.now(), summary: null };
  idx.slots.push(slot);
  idx.active = slot.id;
  writeIndex(store, idx);
  return slot.id;
}

export function renameSlot(store, id, name) {
  const idx = readIndex(store);
  const slot = idx.slots.find((s) => s.id === id);
  if (!slot) throw new Error('Spielstand nicht gefunden');
  slot.name = String(name).trim().slice(0, 40) || slot.name;
  writeIndex(store, idx);
}

/** Löscht einen Spielstand; war er aktiv, wird der zuletzt gespielte andere aktiv (oder keiner). */
export function deleteSlot(store, id) {
  const idx = syncActive(store);
  const rest = idx.slots.filter((s) => s.id !== id);
  store.removeItem(blobKey(id));
  if (idx.active === id) {
    clearActive(store);
    const next = [...rest].sort((a, b) => b.updated - a.updated)[0];
    idx.slots = rest;
    idx.active = null;
    writeIndex(store, idx);
    if (next) activate(store, next.id);
    return;
  }
  idx.slots = rest;
  writeIndex(store, idx);
}

// ---- Export / Import -------------------------------------------------------------------------

/** Spielstand als Text (JSON) zum Speichern in einer Datei. */
export function exportSlot(store, id) {
  const idx = syncActive(store);
  const slot = idx.slots.find((s) => s.id === id);
  if (!slot) throw new Error('Spielstand nicht gefunden');
  const raw = idx.active === id ? readActive(store) : parse(store.getItem(blobKey(id)));
  if (!raw?.career) throw new Error('Spielstand ist leer');
  const data = { career: parse(raw.career), world: parse(raw.world), real: parse(raw.real), drill: parse(raw.drill) };
  return JSON.stringify({ app: EXPORT_APP, format: EXPORT_FORMAT, name: slot.name, exportedAt: new Date().toISOString(), data });
}

/**
 * Importiert eine Exportdatei als neuen (inaktiven) Spielstand. `worldVersion`: aktuelle Weltversion; eine Welt anderer
 * Version wird verworfen und beim Laden neu aufgebaut. Rückgabe: { id, droppedWorld }.
 */
export function importSlot(store, text, { worldVersion } = {}) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT) throw new Error('Datei zu groß oder unlesbar');
  const doc = parse(text);
  if (doc?.app !== EXPORT_APP || !doc.data) throw new Error('Das ist keine Darts-Manager-Datei');
  if (doc.format > EXPORT_FORMAT) throw new Error('Die Datei stammt aus einer neueren Version der App');
  const c = doc.data.career;
  if (!c || c.v !== 1 || !c.player?.ratings || typeof c.week !== 'number') throw new Error('Die Karriere in der Datei ist beschädigt');
  let world = doc.data.world;
  let droppedWorld = false;
  if (world && worldVersion !== undefined && world.v !== worldVersion) { world = null; droppedWorld = true; }
  const idx = syncActive(store);
  const id = newId();
  const blob = { career: JSON.stringify(c), world: world ? JSON.stringify(world) : null, real: doc.data.real ? JSON.stringify(doc.data.real) : null, drill: doc.data.drill ? JSON.stringify(doc.data.drill) : null };
  write(store, blobKey(id), JSON.stringify(blob));
  idx.slots.push({ id, name: String(doc.name ?? c.player.name).slice(0, 40), created: Date.now(), updated: Date.now(), summary: summarize(c) });
  writeIndex(store, idx);
  return { id, droppedWorld };
}
