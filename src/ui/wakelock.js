// Bildschirm anlassen, solange ein Real-Life-Match läuft (sonst sperrt das Handy mitten im Leg).
let lock = null;
let wanted = false;

async function request() {
  if (!wanted || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
  } catch { /* nicht erlaubt (z. B. Energiesparmodus): kein Problem */ }
}

document.addEventListener('visibilitychange', request); // beim Zurückkehren zur App erneut anfordern

export function keepAwake(on) {
  wanted = on;
  if (on) request();
  else { lock?.release().catch(() => {}); lock = null; }
}
