// Seed-basierter Zufall (mulberry32). Der Zustand ist eine einzelne Zahl und
// damit speicherbar: createRng(rng.state()) setzt exakt an derselben Stelle fort.
export function createRng(seed = 1) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    // Standardnormalverteilung (Box-Muller, ohne Zwischenspeicher → Zustand bleibt eine Zahl)
    gauss() {
      const u1 = 1 - next();
      const u2 = next();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
    int(n) {
      return Math.floor(next() * n);
    },
    state: () => s,
  };
}
