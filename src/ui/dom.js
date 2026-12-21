// Kleine DOM-Helfer. Alle Texte aus Daten laufen durch esc().
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt1 = (n) => (Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '–');
export const pct = (p, digits = 0) => (p === null || p === undefined ? '–' : `${(p * 100).toFixed(digits).replace('.', ',')} %`);

/** Kleiner Info-Knopf: der Erklärtext erscheint erst auf Klick in einem Fenster (siehe installInfo). Text ohne HTML. */
export const info = (text, title = '') => `<button type="button" class="info" data-info="${esc(String(text).replace(/\s+/g, ' ').trim())}" data-title="${esc(title)}" aria-label="Info${title ? `: ${esc(title)}` : ''}">i</button>`;

/** Einmalig aufrufen: öffnet das Info-Fenster bei Klick auf einen Info-Knopf; schließt per Klick daneben, ✕ oder Esc. */
export function installInfo() {
  let pop = null;
  const close = () => { pop?.remove(); pop = null; };
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.info[data-info]');
    if (!btn) { if (pop && e.target.closest('.infopop') && (e.target.classList.contains('infopop') || e.target.closest('[data-close]'))) close(); return; }
    e.preventDefault(); e.stopPropagation();
    close();
    pop = document.createElement('div');
    pop.className = 'infopop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'true');
    pop.innerHTML = `<div class="infocard"><button type="button" class="infox" data-close aria-label="Schließen">✕</button><h3></h3><p></p><button type="button" class="primary" data-close>Verstanden</button></div>`;
    pop.querySelector('h3').textContent = btn.dataset.title || 'Info';
    pop.querySelector('p').textContent = btn.dataset.info;
    document.body.appendChild(pop);
    pop.querySelector('.primary').focus();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}
