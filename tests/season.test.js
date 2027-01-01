import { describe, it, expect } from 'vitest';
import { SEASON } from '../src/core/season.js';
import { EVENTS, PRIORITY, eventInfo, slotOf, weekEvents, weekShows } from '../src/core/calendar.js';
import { weekStart, dayRange } from '../src/core/gamecal.js';
import { EVENT_COSTS } from '../src/core/economy.js';
import { createWorld, addHuman, enterEvent, leaveEvent, isEntered, stepWorld, resolveHumanMatch, pendingOf, HUMAN_ID } from '../src/core/world.js';
import { createRealCareer } from '../src/core/reallife.js';

const DAY = 86400000;
const iso = (week, id) => { const x = eventInfo(week, id); const a = weekStart(week) + x.day * DAY; const d = (t) => new Date(t).toISOString().slice(0, 10); return [d(a), d(a + (x.days - 1) * DAY)]; };

describe('PDC-Kalender 2027', () => {
  it('Termine der großen Turniere', () => {
    const at = (id) => iso(SEASON.find((x) => x.id === id).week, id);
    expect(at('qschool')).toEqual(['2027-01-04', '2027-01-10']);
    expect(at('masters')).toEqual(['2027-01-27', '2027-01-31']);
    expect(at('ukopen')).toEqual(['2027-03-05', '2027-03-07']);
    expect(at('league')).toEqual(['2027-05-27', '2027-05-27']);
    expect(at('euroopen')).toEqual(['2027-06-18', '2027-06-20']);
    expect(at('matchplay')).toEqual(['2027-07-17', '2027-07-25']);
    expect(at('grandprix')).toEqual(['2027-09-27', '2027-10-03']);
    expect(at('eurochamp')).toEqual(['2027-10-26', '2027-10-31']);
    expect(at('grandslam')).toEqual(['2027-11-06', '2027-11-14']);
    expect(at('pcfinals')).toEqual(['2027-11-26', '2027-11-28']);
  });
  it('European Tour beginnt freitags (München zu Ostern samstags), Players Championships liegen unter der Woche', () => {
    for (const x of SEASON.filter((e) => e.id === 'euro')) expect(x.day, x.title).toBe(x.place === 'München' ? 5 : 4);
    for (const x of SEASON.filter((e) => e.id === 'pro')) expect(x.day, x.title).toBeLessThan(3);
    for (const x of SEASON.filter((e) => e.id === 'challenge')) expect(x.day, x.title).toBe(4);
  });
  it('jedes Turnier höchstens einmal je Woche, mit Vorlage, Rang in der Besetzung und Kosten', () => {
    expect(new Set(SEASON.map((x) => `${x.week}:${x.id}`)).size).toBe(SEASON.length);
    for (const x of SEASON) { expect(EVENTS[x.id]).toBeTruthy(); expect(PRIORITY).toContain(x.id); expect(EVENT_COSTS[x.id]).toBeDefined(); expect(x.week).toBeGreaterThanOrEqual(0); expect(x.week).toBeLessThan(52); }
  });
  it('spätere Saisons wiederholen die Wochen; Zusatztermine nur zur Anzeige', () => {
    expect(weekEvents(52 + 5)).toEqual(weekEvents(5));
    expect(weekEvents(5)).toEqual(['euro', 'pro', 'amateur']);
    expect(weekShows(22)[0].title).toBe('World Cup of Darts');
    expect(dayRange(5, 4, 3)).toBe('Fr 12.–So 14. Feb.');
    expect(dayRange(16, 4, 3)).toBe('Fr 30. Apr.–So 2. Mai'.replace('Apr.', 'Apr.'));
  });
});

describe('Zwei Turniere in einer Woche', () => {
  const base = { ...createWorld({ seed: 9, week: 5 }) };
  const world = { ...addHuman(base, createRealCareer({ seed: 3 }).player, 'DE') };
  const carded = { ...world, cards: { ...world.cards, [HUMAN_ID]: 200 } };
  it('Anmeldung: je Platz eine, Abmelden einzeln, alte Spielstände mit einer ID bleiben gültig', () => {
    expect(slotOf('pro')).toBe('mid');
    let w = enterEvent(enterEvent(carded, 5, 'pro'), 5, 'euro');
    expect(w.entries[5]).toEqual(['pro', 'euro']);
    w = enterEvent(w, 5, 'amateur');
    expect(w.entries[5]).toEqual(['pro', 'amateur']);
    expect(leaveEvent(leaveEvent(w, 5, 'pro'), 5, 'amateur').entries[5]).toBeUndefined();
    expect(isEntered({ ...carded, entries: { 5: 'euro' } }, 5, 'euro')).toBe(true);
  });
  it('erst Players Championship, dann European Tour; danach ist die Woche zu Ende', () => {
    let r = stepWorld(enterEvent(enterEvent(carded, 5, 'euro'), 5, 'pro'));
    const seen = [];
    for (let i = 0; i < 30 && r.pending; i++) { seen.push(r.pending.event); r = resolveHumanMatch(JSON.parse(JSON.stringify(r.world)), { winner: pendingOf(r.world).opponent.id, legs: [0, r.pending.fmt.legsToWinSet] }); }
    expect([...new Set(seen)]).toEqual(['pro', 'euro']);
    expect(r.world.week).toBe(6);
    expect(r.events.filter((e) => e.human).map((e) => e.name).sort()).toEqual(['European Tour 1, Kiel', 'Players Championship 1/2']);
    expect(r.events.find((e) => e.id === 'euro').count).toBe(48);
  });
});
