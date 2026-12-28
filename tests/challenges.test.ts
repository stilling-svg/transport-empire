import { describe, expect, it } from 'vitest';
import { monthIndex } from '../src/sim/calendar.ts';
import { SCENARIOS, checkChallenge, dailyChallenge, dayName, endYear, medalFor, scoreOf, scoreText, startChallenge, type Challenge } from '../src/sim/challenges.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { loadGame, saveGame, saveGameToString } from '../src/sim/save.ts';
import { World } from '../src/sim/world.ts';
import { validateMap } from '../src/mapgen/validate.ts';
import { BusBot, ExpandingBot } from './bot.ts';
import { addTown, flatMap, row } from './helpers.ts';

/** Plays until the challenge is over; returns the result. */
async function play(w: World, ...bots: Array<{ monthly(): void }>): Promise<NonNullable<Challenge['result']>> {
  let month = 0;
  while (!w.challenge!.result && w.status === 'playing') {
    for (let t = 0; t < TICKS_PER_DAY; t++) w.step();
    const m = monthIndex(w.day);
    if (m === month) continue;
    month = m;
    for (const b of bots) b.monthly();
    if (m % 12 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return w.challenge!.result!;
}

const dates = Array.from({ length: 40 }, (_, k) => dayName(new Date(2027, 0, 1 + k)));

describe('daily challenge', () => {
  it('is the same for everybody on a date, and another one the next day', () => {
    expect(dailyChallenge('2027-01-05')).toEqual(dailyChallenge('2027-01-05'));
    expect(startChallenge(dailyChallenge('2027-01-05')).map).toEqual(startChallenge(dailyChallenge('2027-01-05')).map);
    const plans = dates.map(dailyChallenge);
    expect(new Set(plans.map((p) => p.seed)).size).toBe(dates.length);
    for (let k = 1; k < plans.length; k++) expect(plans[k]!.challenge.text).not.toBe(plans[k - 1]!.challenge.text);
    expect(new Set(plans.map((p) => p.settings.preset)).size).toBe(5);
  });

  it('uses the player’s own calendar day', () => {
    expect(dayName(new Date(2026, 11, 3, 23, 59))).toBe('2026-12-03');
  });

  it('always runs its full five years, also after gold', () => {
    const w = startChallenge(dailyChallenge('2027-01-02'));
    w.finance.earn(1e9);
    w.company.carried.passengers = 1e9;
    w.company.carried.mail = 1e9;
    w.company.carried.coal = 1e9;
    while (w.year < 1934) for (let t = 0; t < TICKS_PER_DAY; t++) w.step();
    expect(w.challenge!.result).toBeUndefined();
    while (w.status === 'playing') w.step();
    expect(w.year).toBe(endYear(w.challenge!));
    expect(w.challenge!.result!.medal).toBe(3);
    expect(w.gameEvents).toEqual(['won']);
  });
});

describe('scenarios', () => {
  it('have good maps, rising medals and their own names', () => {
    expect(new Set(SCENARIOS.map((s) => s.challenge.id)).size).toBe(SCENARIOS.length);
    for (const s of SCENARIOS) {
      const w = startChallenge(s);
      expect(validateMap(w.map), s.challenge.id).toEqual([]);
      const [a, b, c] = s.challenge.medals;
      expect(a < b && b < c, s.challenge.id).toBe(true);
      expect(scoreOf(w, w.challenge!)).toBe(0);
      if (s.challenge.goal === 'towns') expect(c).toBeLessThanOrEqual(w.map.towns.length);
      if (s.challenge.cargo === 'cars') for (const t of ['iron_mine', 'coal_mine', 'steel_mill', 'car_factory']) expect(w.map.industries.some((i) => i.type === t)).toBe(true);
    }
  });

  // Simple computer players: they must get a medal, but not find it too easy.
  const coal = [{ source: 'coal_mine', target: 'power_station', cargo: 'coal' as const }] as const;
  it.each<[string, (w: World) => Array<{ monthly(): void }>, number]>([
    ['coal-rush', (w) => [new ExpandingBot(w, coal)], 1],
    ['island-hopper', (w) => [new BusBot(w)], 1],
    ['desert-oil', (w) => [new BusBot(w)], 1],
    ['mountain-line', (w) => [new BusBot(w)], 1],
  ])('%s can be won by a simple player', async (id, bots, medal) => {
    const w = startChallenge(SCENARIOS.find((s) => s.challenge.id === id)!);
    expect((await play(w, ...bots(w))).medal).toBeGreaterThanOrEqual(medal);
  }, 60_000);

  it('end at once when gold is won', () => {
    const w = startChallenge(SCENARIOS[0]!);
    w.company.carried.coal = w.challenge!.medals[2];
    for (let t = 0; t < 32 * TICKS_PER_DAY; t++) w.step();
    expect(w.status).toBe('won');
    expect(w.challenge!.result).toEqual({ score: w.challenge!.medals[2], medal: 3 });
    // Playing on does not start it again.
    w.playOn();
    expect(w.status).toBe('free');
    expect(checkChallenge(w)).toBeNull();
  });

  it('end without a medal when time runs out, whatever the ordinary goal says', async () => {
    const w = startChallenge(SCENARIOS[1]!);
    expect(await play(w)).toEqual({ score: 0, medal: 0 });
    expect(w.status).toBe('timeUp');
    expect(w.year).toBe(endYear(w.challenge!));
  });
});

describe('counting', () => {
  const base: Challenge = { id: 'x', title: '', text: '', tip: '', goal: 'cargo', cargo: 'passengers', medals: [10, 20, 30], years: 5, population: [] };

  it('gives the right medal and text', () => {
    expect([0, 9, 10, 29, 30, 99].map((n) => medalFor(base, n))).toEqual([0, 0, 1, 2, 3, 3]);
    expect(scoreText(base, 1200)).toBe('1,200 passengers');
    expect(scoreText({ goal: 'cargo', cargo: 'coal' }, 1200)).toBe('1,200 t of coal');
    expect(scoreText({ goal: 'profit' }, -1200)).toBe('-$1,200');
    expect(scoreText({ goal: 'towns' }, 1)).toBe('1 town');
  });

  it('leaves out trips within one town', () => {
    const map = flatMap(40, 16);
    addTown(map, 8, 5);
    addTown(map, 30, 5);
    const w = new World(map);
    w.finance.money = 1e6;
    w.buildRoad(row(map, 8, 3, 33));
    for (const x of [6, 10, 30]) w.placeStop(8 * 40 + x, 'bus');
    w.placeDepot(9 * 40 + 12);
    const [a, b, far] = [...w.stops.keys()];
    const bus = w.buyVehicle(0, 'bus')!;
    w.setRoute(bus.id, [a!, b!]);
    for (let t = 0; t < 60 * TICKS_PER_DAY; t++) w.step();
    expect(w.delivered.passengers).toBeGreaterThan(0);
    expect(scoreOf(w, base)).toBe(0);
    w.setRoute(bus.id, [a!, far!]);
    for (let t = 0; t < 90 * TICKS_PER_DAY; t++) w.step();
    expect(scoreOf(w, base)).toBeGreaterThan(0);
  });

  it('measures the town that grew most', () => {
    const map = flatMap(40, 16);
    addTown(map, 8, 5, 400);
    addTown(map, 30, 5, 1000);
    const w = new World(map);
    map.towns[0]!.population = 600;
    map.towns[1]!.population = 1100;
    expect(scoreOf(w, { ...base, goal: 'growth', population: [400, 1000] })).toBe(50);
  });
});

describe('saving a challenge', () => {
  it('goes on where it was', () => {
    const w = startChallenge(SCENARIOS[0]!);
    for (let t = 0; t < 40 * TICKS_PER_DAY; t++) w.step();
    expect(saveGame(w).summary).toMatchObject({ challenge: 'Coal Rush', running: true });
    const again = loadGame(saveGameToString(w));
    expect(again.challenge).toEqual(w.challenge);
    again.company.carried.coal = 1e6;
    for (let t = 0; t < 32 * TICKS_PER_DAY; t++) again.step();
    expect(again.challenge!.result!.medal).toBe(3);
    expect(saveGame(again).summary.running).toBe(false);
  });

  it('is not in the way of ordinary games', () => {
    const w = new World(flatMap());
    expect(w.challenge).toBeNull();
    expect(loadGame(saveGameToString(w)).challenge).toBeNull();
    expect(saveGame(w).summary.challenge).toBeUndefined();
  });
});
