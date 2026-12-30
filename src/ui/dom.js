// Kleine DOM-Helfer. Alle Texte aus Daten laufen durch esc().
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt1 = (n) => (Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '–');

/** Kleiner Info-Knopf: der Erklärtext erscheint erst auf Klick in einem Fenster (siehe installInfo). Text ohne HTML. */
export const info = (text, title = '') => `<button type="button" class="info" data-info="${esc(String(text).replace(/\s+/g, ' ').trim())}" data-title="${esc(title)}" aria-label="Info${title ? `: ${esc(title)}` : ''}">i</button>`;

/** Kurzes Vibrieren beim Tippen, wo der Browser es kann (Android; Safari auf dem iPhone kennt navigator.vibrate nicht). */
export function buzz(pattern = 8) {
  try { navigator.vibrate?.(pattern); } catch { /* nicht erlaubt */ }
}

/** Fenster am unteren Rand. actions: [{ id, label, cls }]; Rückgabe: Promise mit der gewählten id oder null (geschlossen). */
function sheet({ title, text = '', actions, input = null }) {
  document.querySelector('.infopop')?.dispatchEvent(new CustomEvent('sheetclose')); // höchstens ein Fenster
  const before = document.activeElement;
  const pop = document.createElement('div');
  pop.className = 'infopop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-modal', 'true');
  pop.setAttribute('aria-label', title);
  pop.innerHTML = `<div class="infocard"><button type="button" class="infox" data-sheet="" aria-label="Schließen">✕</button><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${input === null ? '' : `<input class="sheetinput" maxlength="40" value="${esc(input)}">`}<div class="sheetacts">${actions.map((a) => `<button type="button" class="${a.cls ?? ''}" data-sheet="${esc(a.id)}">${esc(a.label)}</button>`).join('')}</div></div>`;
  return new Promise((resolve) => {
    const close = (id) => {
      const field = pop.querySelector('.sheetinput');
      document.removeEventListener('keydown', key);
      pop.remove();
      if (before?.isConnected) before.focus?.({ preventScroll: true });
      resolve(id && field ? field.value : id || null);
    };
    const key = (e) => {
      if (e.key === 'Escape') close(null);
      else if (e.key === 'Enter' && e.target.classList?.contains('sheetinput')) close(actions[0].id);
    };
    pop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sheet]');
      if (b) close(b.dataset.sheet); else if (e.target === pop) close(null);
    });
    pop.addEventListener('sheetclose', () => close(null));
    document.addEventListener('keydown', key);
    document.body.appendChild(pop);
    (pop.querySelector('.sheetinput') ?? pop.querySelector('.sheetacts button')).focus({ preventScroll: true });
  });
}

/** Nachfrage: 'ok', 'alt' (zweite Möglichkeit, falls angegeben) oder null. */
export const ask = (title, text, { ok = 'Ja', alt = '', danger = false } = {}) => sheet({
  title, text, actions: [{ id: 'ok', label: ok, cls: danger ? 'danger' : 'primary' }, ...(alt ? [{ id: 'alt', label: alt }] : []), { id: '', label: 'Abbrechen', cls: 'ghost' }],
});
/** Hinweis mit einem Knopf. */
export const tell = (title, text) => sheet({ title, text, actions: [{ id: 'ok', label: 'Verstanden', cls: 'primary' }] });
/** Texteingabe: der Text oder null (abgebrochen). */
export const askText = (title, value) => sheet({ title, input: value, actions: [{ id: 'ok', label: 'Speichern', cls: 'primary' }, { id: '', label: 'Abbrechen', cls: 'ghost' }] });

/** Kurze Meldung oben, verschwindet von selbst. kind: '' | 'good' | 'bad'. */
export function toast(text, kind = '') {
  let host = document.querySelector('.toasts');
  if (!host) { host = document.createElement('div'); host.className = 'toasts'; host.setAttribute('role', 'status'); document.body.appendChild(host); }
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = text;
  host.appendChild(t);
  while (host.children.length > 3) host.firstChild.remove();
  setTimeout(() => t.remove(), 3200);
}

/** Große Einblendung über dem Match (180, Bust, Leg …); fängt keine Eingaben ab. */
export function callout(text, kind = '') {
  document.querySelector('.callout')?.remove();
  const c = document.createElement('div');
  c.className = `callout ${kind}`;
  c.setAttribute('aria-hidden', 'true'); // steht auch im Verlauf
  c.style.setProperty('--n', text.length); // lange Wörter kleiner, damit sie auf schmale Schirme passen
  c.innerHTML = `<b>${esc(text)}</b>`;
  document.body.appendChild(c);
  setTimeout(() => c.remove(), 1100);
}

/**
 * Ersetzt den Inhalt über draw() und behält, was der Nutzer eingestellt hat: aufgeklappte Bereiche, getippte Werte,
 * seitliche Scrollpositionen. Nur für dasselbe Bild verwenden (gleicher Aufbau).
 */
export function redraw(root, draw) {
  const open = [...root.querySelectorAll('details')].map((d) => d.open);
  const fields = [...root.querySelectorAll('input[id]:not([type=checkbox]):not([type=file]), select[id]')].map((f) => [f.id, f.value]);
  const scroll = [...root.querySelectorAll('.wnav, .tablewrap')].map((s) => s.scrollLeft);
  draw();
  const now = root.querySelectorAll('details');
  if (now.length === open.length) now.forEach((d, i) => { d.open = open[i]; });
  for (const [id, v] of fields) { const f = root.querySelector(`#${id}`); if (f) f.value = v; }
  const boxes = root.querySelectorAll('.wnav, .tablewrap');
  if (boxes.length === scroll.length) boxes.forEach((s, i) => { s.scrollLeft = scroll[i]; });
}

/** Einmalig aufrufen: Info-Knöpfe öffnen ihr Fenster; jeder Knopf gibt beim Drücken eine kurze Rückmeldung. */
export function installInfo() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.info[data-info]');
    if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    tell(btn.dataset.title || 'Info', btn.dataset.info);
  }, true);
  document.addEventListener('pointerdown', (e) => { if (e.target.closest?.('button:not(:disabled)')) buzz(); }, { passive: true });
}
