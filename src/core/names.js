// Fiktive Namen: Vornamen aus kleinen Listen, Nachnamen aus Silben je Länderstil.
// Keine echten Personen: Nachnamen entstehen aus Silben und werden je Welt auf Einmaligkeit geprüft.
export const COUNTRIES = [
  { code: 'GB-ENG', name: 'England', weight: 14, first: ['Tom', 'Liam', 'Callum', 'Jack', 'Harry', 'Ben', 'Ryan', 'Josh', 'Danny', 'Rob'], syl: [['Ash', 'Brad', 'Cart', 'Dun', 'Fen', 'Gar', 'Hol', 'Kin', 'Mar', 'Pen', 'Rad', 'Stan', 'Wil'], ['ford', 'ley', 'ton', 'wick', 'worth', 'field', 'by', 'ham', 'son']] },
  { code: 'GB-SCT', name: 'Schottland', weight: 5, first: ['Fraser', 'Ewan', 'Callan', 'Rory', 'Hamish', 'Alasdair', 'Euan'], syl: [['Mac', 'Dun', 'Kil', 'Glen', 'Bal', 'Cam', 'Strath'], ['ross', 'leith', 'more', 'gowan', 'craig', 'duff', 'kirk']] },
  { code: 'GB-WLS', name: 'Wales', weight: 3, first: ['Gareth', 'Rhys', 'Dai', 'Owain', 'Iwan', 'Huw'], syl: [['Pen', 'Tre', 'Llan', 'Bron', 'Cae', 'Pryd'], ['wyn', 'dafydd', 'ross', 'ellis', 'gruff', 'moor']] },
  { code: 'IE', name: 'Irland', weight: 3, first: ['Cian', 'Conor', 'Darragh', 'Eoin', 'Niall', 'Sean'], syl: [['O’', 'Mac', 'Fitz', 'Kil', 'Dun', 'Cor'], ['rourke', 'brennan', 'gallen', 'doran', 'keegan', 'maher']] },
  { code: 'NL', name: 'Niederlande', weight: 12, first: ['Daan', 'Sven', 'Ruben', 'Jeroen', 'Bram', 'Stijn', 'Joost', 'Wout'], syl: [['van der ', 'de ', 'van ', 'ter ', 'op den '], ['Meer', 'Boom', 'Velde', 'Linden', 'Brink', 'Hoek', 'Sluis', 'Kamp']] },
  { code: 'BE', name: 'Belgien', weight: 4, first: ['Thibault', 'Mathis', 'Lars', 'Wannes', 'Yannick'], syl: [['Ver', 'De', 'Van', 'Hen', 'Dewil'], ['meulen', 'cuyper', 'kerckhove', 'laere', 'bruyne', 'baere']] },
  { code: 'DE', name: 'Deutschland', weight: 12, first: ['Jonas', 'Lukas', 'Felix', 'Max', 'Tobias', 'Nico', 'Moritz', 'Jan', 'Paul'], syl: [['Brand', 'Eck', 'Fried', 'Hart', 'Kess', 'Lind', 'Rau', 'Stein', 'Voll', 'Weid', 'Zeh'], ['mann', 'ner', 'berg', 'hof', 'bach', 'ler', 'feld', 'kamp', 'ig']] },
  { code: 'AT', name: 'Österreich', weight: 3, first: ['Florian', 'Matthias', 'Stefan', 'Lorenz', 'Dominik'], syl: [['Gru', 'Hof', 'Lein', 'Pich', 'Rain', 'Traun'], ['bauer', 'moser', 'thaler', 'huber', 'egger', 'leitner']] },
  { code: 'PL', name: 'Polen', weight: 5, first: ['Kacper', 'Marek', 'Piotr', 'Bartek', 'Szymon', 'Dawid'], syl: [['Kow', 'Nowa', 'Wisz', 'Zaj', 'Dąb', 'Jab'], ['alski', 'owicz', 'czyk', 'ewski', 'iński', 'arz']] },
  { code: 'DK', name: 'Dänemark', weight: 4, first: ['Mikkel', 'Rasmus', 'Soren', 'Anders', 'Emil'], syl: [['Holm', 'Lund', 'Berg', 'Skov', 'Kjær', 'Strand'], ['gaard', 'sen', 'strup', 'by', 'mark', 'vig']] },
  { code: 'ES', name: 'Spanien', weight: 3, first: ['Mateo', 'Iker', 'Dario', 'Hugo', 'Lucas'], syl: [['Que', 'Mora', 'Cas', 'Sal', 'Ib', 'Var'], ['zada', 'ntero', 'tillo', 'vedra', 'rrieta', 'lardo']] },
  { code: 'AU', name: 'Australien', weight: 5, first: ['Kane', 'Brodie', 'Hayden', 'Mitch', 'Cooper', 'Zac'], syl: [['Black', 'Wheel', 'Mor', 'Tar', 'Gil', 'Hast'], ['wood', 'er', 'gan', 'ley', 'stone', 'brook']] },
  { code: 'US', name: 'USA', weight: 4, first: ['Ethan', 'Mason', 'Tyler', 'Colby', 'Wyatt'], syl: [['Hale', 'Mer', 'Dray', 'Rowe', 'Tuck', 'Pres'], ['ton', 'cer', 'ford', 'well', 'man', 'ley']] },
  { code: 'JP', name: 'Japan', weight: 2, first: ['Haru', 'Kenji', 'Daichi', 'Ren', 'Sora'], syl: [['Ao', 'Kuro', 'Mina', 'Taka', 'Shira', 'Yama'], ['saki', 'moto', 'hara', 'zawa', 'bayashi', 'mura']] },
];

const cap = (s) => (s.length ? s[0].toUpperCase() + s.slice(1) : s);

/** Erzeugt einen Namen; `taken` (Set) verhindert Doppelte, bei Kollision wird neu gewürfelt. */
export function makeName(country, rng, taken) {
  for (let tries = 0; tries < 50; tries++) {
    const first = country.first[rng.int(country.first.length)];
    const a = country.syl[0][rng.int(country.syl[0].length)];
    const b = country.syl[1][rng.int(country.syl[1].length)];
    const last = a.endsWith(' ') ? a + cap(b) : cap(a + b);
    const full = `${first} ${last}`;
    if (!taken.has(full)) { taken.add(full); return full; }
  }
  const full = `${country.first[0]} ${cap(country.syl[0][0] + country.syl[1][0])} ${taken.size}`;
  taken.add(full);
  return full;
}

export function pickCountry(rng) {
  const total = COUNTRIES.reduce((t, c) => t + c.weight, 0);
  let x = rng.next() * total;
  for (const c of COUNTRIES) { x -= c.weight; if (x < 0) return c; }
  return COUNTRIES[0];
}

// Weitere Länder echter Profis (src/data/pros.js); für sie gibt es keine erfundenen Namen
const MORE = { 'GB-NIR': 'Nordirland', SE: 'Schweden', NO: 'Norwegen', FI: 'Finnland', IS: 'Island', CZ: 'Tschechien', SK: 'Slowakei', HU: 'Ungarn', HR: 'Kroatien', SI: 'Slowenien', LV: 'Lettland', LT: 'Litauen', EE: 'Estland', CH: 'Schweiz', FR: 'Frankreich', IT: 'Italien', PT: 'Portugal', GI: 'Gibraltar', CA: 'Kanada', NZ: 'Neuseeland', ZA: 'Südafrika', KE: 'Kenia', PH: 'Philippinen', HK: 'Hongkong', CN: 'China', IN: 'Indien', SG: 'Singapur', TW: 'Taiwan', MO: 'Macau', MT: 'Malta', BG: 'Bulgarien', RO: 'Rumänien', RS: 'Serbien', UA: 'Ukraine', BR: 'Brasilien', AR: 'Argentinien', MN: 'Mongolei', BH: 'Bahrain', SA: 'Saudi-Arabien', IL: 'Israel', GR: 'Griechenland', TR: 'Türkei' };
/** Ländername zum Code. */
export const countryName = (code) => COUNTRIES.find((c) => c.code === code)?.name ?? MORE[code] ?? code;
