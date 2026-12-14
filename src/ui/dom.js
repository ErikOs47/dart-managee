// Kleine DOM-Helfer. Alle Texte aus Daten laufen durch esc().
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt1 = (n) => (Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '–');
export const pct = (p, digits = 0) => (p === null || p === undefined ? '–' : `${(p * 100).toFixed(digits).replace('.', ',')} %`);
