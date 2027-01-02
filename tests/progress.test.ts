import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { DEFAULT_SETTINGS, Occupant, Terrain, type Difficulty } from '../src/mapgen/types.ts';
import { RoadOwner, TICKS_PER_DAY } from '../src/sim/constants.ts';
import { isAwarded, type Subsidy } from '../src/sim/subsidies.ts';
import { World } from '../src/sim/world.ts';
import { buildCoalLine } from './bot.ts';
import { addTown, col, flatMap, row } from './helpers.ts';

const runDays = (w: World, days: number): void => {
  for (let t = 0; t < days * TICKS_PER_DAY; t++) w.step();
};
const breather = () => new Promise((r) => setTimeout(r, 0));

function worldFor(difficulty: Difficulty, size = 24): World {
  const map = flatMap(size, size);
  map.settings = { ...DEFAULT_SETTINGS, size: 'small', difficulty };
  return new World(map);
}

/** Day number of the first of a month (month 0 = January). */
function dayOf(year: number, month: number): number {
  return Math.round((Date.UTC(year, month, 1) - Date.UTC(1930, 0, 1)) / 86_400_000);
}

describe('difficulty', () => {
  it('sets money, loans and the goal', () => {
    const easy = worldFor('easy');
    const hard = worldFor('hard');
    expect(easy.money).toBe(300000);
    expect(hard.money).toBe(100000);
    expect(easy.finance.maxLoan).toBeGreaterThan(hard.finance.maxLoan);
    expect(easy.rules.goal).toBeLessThan(hard.rules.goal);
    expect(worldFor('sandbox').rules.goal).toBe(0);
  });
});

describe('end of the game', () => {
  it('goes bankrupt after 6 months with no money and a full loan, with warnings first', () => {
    const w = worldFor('normal');
    while (w.finance.borrow());
    w.finance.money = -1000;
    const warnings = () => w.news.filter((n) => n.text.startsWith('Warning: no money')).length;
    runDays(w, 31 * 3 + 2);
    expect(warnings()).toBe(2); // after 1 and 3 months
    expect(w.status).toBe('playing');
    runDays(w, 31 * 3 + 2);
    expect(w.status).toBe('bankrupt');
    expect(w.gameEvents).toEqual(['bankrupt']);
  });

  it('forgives a bad patch once money comes back', () => {
    const w = worldFor('normal');
    while (w.finance.borrow());
    w.finance.money = -1000;
    runDays(w, 31 * 4);
    expect(w.brokeMonths).toBeGreaterThan(2);
    w.finance.money = 50000;
    runDays(w, 32);
    expect(w.brokeMonths).toBe(0);
  });

  it('is won when the total profit reaches the goal, and can go on', () => {
    const w = worldFor('easy');
    w.finance.earn(w.rules.goal);
    runDays(w, 32);
    expect(w.status).toBe('won');
    expect(w.gameEvents).toEqual(['won']);
    w.playOn();
    expect(w.status).toBe('free');
    runDays(w, 62);
    expect(w.gameEvents.length).toBe(1);
  });

  it('ends with "time up" on 1 January 1960 if the goal is not reached', () => {
    const w = worldFor('normal');
    w.tick = dayOf(1959, 11) * TICKS_PER_DAY;
    runDays(w, 2);
    expect(w.status).toBe('playing');
    runDays(w, 31);
    expect(w.status).toBe('timeUp');
    w.playOn();
    expect(w.status).toBe('free');
  });

  it('has no goal in the sandbox', () => {
    const w = worldFor('sandbox');
    w.finance.earn(1e9);
    runDays(w, 40);
    expect(w.status).toBe('free');
    expect(w.gameEvents.length).toBe(0);
  });
});

/** A town in the middle of a flat map with a bus line between two of its stops. */
function townWithBuses(served: boolean): World {
  const map = flatMap(48, 48);
  addTown(map, 24, 24, 600);
  // A second town far away so passengers have somewhere to go.
  addTown(map, 44, 26, 300);
  const w = new World(map);
  w.finance.money = 1e7;
  if (served) {
    w.buildRoad(row(map, 24, 26, 44));
    w.placeStop(24 * 48 + 27, 'bus');
    w.placeStop(24 * 48 + 43, 'bus');
    w.placeDepot(23 * 48 + 35);
    for (let k = 0; k < 3; k++) {
      const b = w.buyVehicle(0, 'bus')!;
      w.setRoute(b.id, [...w.stops.keys()]);
    }
  }
  return w;
}

describe('town growth', () => {
  it('is faster with service, builds houses and streets, and never on player land', async () => {
    const quiet = townWithBuses(false);
    const busy = townWithBuses(true);
    const housesOf = (w: World) => {
      let n = 0;
      for (let i = 0; i < w.map.occupant.length; i++) if (w.map.occupant[i] === Occupant.Town && w.map.occupantId[i] === 0) n++;
      return n;
    };
    const before = housesOf(busy);
    const playerTiles = [...busy.roads.keys()].filter((i) => busy.roadOwner[i] === RoadOwner.Player);
    for (let year = 0; year < 8; year++) {
      runDays(quiet, 365);
      runDays(busy, 365);
      await breather();
    }
    expect(busy.map.towns[0]!.population).toBeGreaterThan(quiet.map.towns[0]!.population * 1.1);
    expect(busy.map.towns[0]!.population).toBeGreaterThan(600 * 1.15);
    expect(housesOf(busy)).toBeGreaterThan(before);
    for (const i of playerTiles) {
      expect(busy.roadOwner[i]).toBe(RoadOwner.Player);
      expect(busy.map.occupant[i]).toBe(Occupant.None);
    }
    expect(busy.townStats[0]!.reputation).toBeGreaterThan(60);
  });

  it('keeps town streets when the player undoes older building', () => {
    const map = flatMap(48, 48);
    addTown(map, 24, 24, 3000); // overcrowded: builds at once
    const w = new World(map);
    w.finance.money = 1e6;
    w.buildRoad(row(map, 5, 2, 10));
    const streetCount = () => w.roadOwner.filter((o) => o === RoadOwner.Town).length;
    const before = streetCount();
    runDays(w, 1100);
    expect(streetCount()).toBeGreaterThan(before); // ran out of room next to the streets
    const streets = w.roads.slice();
    expect(w.undo()).toBe(true);
    for (let i = 0; i < streets.length; i++) {
      if (w.roadOwner[i] === RoadOwner.Town) expect(w.roads[i]).toBe(streets[i]);
    }
  });
});

describe('reputation', () => {
  it('drops when trees are felled nearby and blocks stations below 20', () => {
    const map = flatMap(32, 32);
    addTown(map, 16, 16, 400);
    for (let x = 2; x < 30; x++) for (let y = 11; y < 14; y++) map.terrain[y * 32 + x] = Terrain.Forest;
    const w = new World(map);
    w.finance.money = 1e6;
    expect(w.townStats[0]!.reputation).toBe(50);
    w.buildRoad(row(map, 13, 6, 26));
    expect(w.townStats[0]!.reputation).toBeLessThan(20);
    const res = w.placeStop(13 * 32 + 16, 'bus');
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('refuses');
    // Far from the town it is fine.
    w.buildRoad(col(map, 2, 20, 26));
    expect(w.placeStop(23 * 32 + 2, 'bus').ok).toBe(true);
  });
});

describe('subsidies', () => {
  it('are offered every few months on a real map', async () => {
    const w = new World(generateMap('subsidy-1', { size: 'medium' }));
    for (let m = 0; m < 24; m++) {
      runDays(w, 30);
      if (m % 6 === 0) await breather();
    }
    const offered = w.news.filter((n) => n.text.startsWith('Subsidy offered')).length;
    expect(offered).toBeGreaterThanOrEqual(3);
    expect(offered).toBeLessThanOrEqual(16);
  });

  it('are won by the first delivery and pay extra', async () => {
    const make = (withSubsidy: boolean) => {
      const w = new World(generateMap('bot-1', { size: 'medium' }));
      const line = buildCoalLine(w, 2)!;
      const from = w.stops.get(line.sourceStop)!.industries[0]!;
      const to = w.stops.get(line.targetStop)!.industries.find((id) => w.map.industries[id]!.type === 'power_station')!;
      // No random offers in this test.
      w.subsidyRng.chance = () => false;
      if (withSubsidy) {
        const s: Subsidy = { id: 99, cargo: 'coal', from: { kind: 'industry', id: from }, to: { kind: 'industry', id: to }, offerEndsDay: 5000, awardedUntilDay: 0, multiplier: 1.5 };
        w.subsidies.push(s);
      }
      return w;
    };
    const plain = make(false);
    const bonus = make(true);
    for (let k = 0; k < 6; k++) {
      runDays(plain, 30);
      runDays(bonus, 30);
      await breather();
    }
    expect(isAwarded(bonus.subsidies[0]!)).toBe(true);
    expect(bonus.news.some((n) => n.text.startsWith('Subsidy won'))).toBe(true);
    const inc = (w: World) => w.finance.thisYear.income + w.finance.lastYear.income;
    expect(inc(bonus)).toBeGreaterThan(inc(plain) * 1.3);
  });
});

describe('new vehicles', () => {
  it('come with the years and are announced', () => {
    const w = worldFor('normal', 32);
    w.finance.money = 1e7;
    w.buildRail(row(w.map, 6, 2, 12));
    w.placeDepot(5 * 32 + 6, 'rail');
    expect(w.isAvailable('falcon')).toBe(false);
    expect(w.buyTrain(0, 'coal', 2, 'falcon')).toBe(null);
    w.tick = dayOf(1954, 11) * TICKS_PER_DAY;
    runDays(w, 33);
    expect(w.isAvailable('falcon')).toBe(true);
    expect(w.news.some((n) => n.text.includes('Falcon'))).toBe(true);
    const t = w.buyTrain(0, 'coal', 2, 'falcon')!;
    expect(t.loco).toBe('falcon');
    // Steel wagons are on sale by then.
    expect(t.price).toBe(90000 + 2 * 8000);
    expect(w.isAvailable('coach')).toBe(false);
    expect(w.isAvailable('swift')).toBe(false);
  });
});
