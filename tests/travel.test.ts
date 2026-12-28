import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { loadGame, saveGameToString } from '../src/sim/save.ts';
import { addTravellers, board, byTown, changeAt, rides, settle, townsFrom, travelFactor } from '../src/sim/travel.ts';
import type { Stop, Vehicle } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { addTown, flatMap, row } from './helpers.ts';

const W = 70;
const runDays = (w: World, days: number): void => {
  for (let t = 0; t < days * TICKS_PER_DAY; t++) w.step();
};

/**
 * Three towns along a road, with a stop in each: A (x 6), B (x 32), C (x 58).
 * `lines` are the routes of one bus each, as letters.
 */
function towns(...lines: string[]): { w: World; at: Record<string, Stop>; buses: Vehicle[] } {
  const map = flatMap(W, 16);
  for (const x of [8, 34, 60]) addTown(map, x, 5);
  const w = new World(map);
  for (const t of map.towns) t.population = 1000;
  w.finance.money = 1e7;
  expect(w.buildRoad(row(map, 8, 2, 66)).ok).toBe(true);
  const at: Record<string, Stop> = {};
  for (const [name, x] of [['A', 6], ['B', 32], ['C', 58]] as const) {
    expect(w.placeStop(8 * W + x, 'bus').ok, name).toBe(true);
    at[name] = w.stops.get(w.stopAt[8 * W + x]!)!;
  }
  expect(w.placeDepot(9 * W + 20).ok).toBe(true);
  const buses = lines.map((line) => {
    const v = w.buyVehicle(0, 'bus')!;
    expect(w.setRoute(v.id, [...line].map((c) => at[c]!.id)).ok).toBe(true);
    return v;
  });
  return { w, at, buses };
}

/** Counts always agree: the parts with the sums. */
function consistent(w: World): void {
  for (const s of w.stops.values()) expect((s.bound ?? []).reduce((n, g) => n + g.n, 0)).toBe(s.waiting.passengers ?? 0);
  for (const v of w.vehicles) if (v.riders) expect(v.riders.reduce((n, g) => n + g.n, 0)).toBe(v.load);
}

describe('where people want to go', () => {
  it('is only where the company can take them', () => {
    const { w, at } = towns('AB');
    expect([...townsFrom(w, at.A!).keys()]).toEqual([1]);
    expect(townsFrom(w, at.C!).size).toBe(0);
    runDays(w, 20);
    expect(at.C!.waiting.passengers ?? 0).toBe(0);
    expect(at.A!.bound!.every((g) => g.to === at.B!.id)).toBe(true);
    consistent(w);
  });

  it('is also behind a change of bus', () => {
    const { w, at } = towns('AB', 'BC');
    expect(rides(w, at.A!.id, at.C!.id)).toBe(2);
    expect(changeAt(w, at.A!.id, at.C!.id)).toBe(at.B);
    expect(changeAt(w, at.A!.id, at.B!.id)).toBeNull();
    expect([...townsFrom(w, at.A!).keys()]).toEqual([1, 2]);
  });

  it('draws more people with more towns, up to a limit', () => {
    expect([0, 1, 2, 3, 6, 20].map(travelFactor)).toEqual([0, 1, 1.1, 1.2, 1.5, 1.5]);
  });

  it('is never the town they are in', () => {
    const { w, at } = towns('AB');
    expect(w.placeStop(8 * W + 10, 'bus').ok).toBe(true);
    const near = w.stops.get(w.stopAt[8 * W + 10]!)!;
    w.setRoute(w.vehicles[0]!.id, [at.A!.id, near.id]);
    expect(near.towns).toEqual([0]);
    expect(townsFrom(w, at.A!).size).toBe(0);
  });

  it('is a bigger town more often than a small one', () => {
    const { w, at } = towns('ABC');
    w.map.towns[1]!.population = 4000;
    addTravellers(w, at.A!, 0, 1500);
    const [big, small] = byTown(w, at.A!.bound!);
    expect(big!.n / small!.n).toBeGreaterThan(2.5);
    expect(big!.n + small!.n).toBe(1500);
  });
});

describe('the journey', () => {
  it('only starts on a vehicle that helps', () => {
    const { w, at, buses } = towns('AB', 'AC');
    addTravellers(w, at.A!, 0, 400);
    const toB = at.A!.bound!.find((g) => g.to === at.B!.id)!.n;
    const bus = buses[0]!;
    bus.capacity = 1000;
    bus.orderIndex = 0;
    board(w, bus, at.A!, at.A!.tile);
    expect(bus.load).toBe(toB);
    expect(at.A!.bound!.map((g) => g.to)).toEqual([at.C!.id]);
    consistent(w);
  });

  it('goes on with another bus after a change, and counts once', () => {
    const { w, at } = towns('AB', 'BC');
    for (let d = 0; d < 200; d++) {
      runDays(w, 1);
      consistent(w);
    }
    // People from A sit in the second bus or have been to C.
    expect(w.company.supplied.has('passengers|town2')).toBe(true);
    const fromA = w.vehicles[1]!.riders!.concat().some((r) => r.home === 0) || at.B!.bound!.some((g) => g.home === 0 && g.to === at.C!.id);
    expect(fromA).toBe(true);
    expect(w.delivered.passengers).toBeGreaterThan(50);
  });

  it('pays no more in two rides than in one of the same speed, and nothing for a detour', () => {
    const earn = (line: string[], from: string, to: string): number => {
      const { w, at, buses } = towns(...line);
      for (const t of w.map.towns) t.population = 0; // nobody else travels
      settle(w, at[from]!);
      at[from]!.bound = [{ to: at[to]!.id, home: 0, n: 30 }];
      at[from]!.waiting.passengers = 30;
      for (const b of buses) b.reliability = 1;
      runDays(w, 120);
      expect(w.delivered.passengers).toBe(30);
      return w.finance.thisYear.income;
    };
    const direct = earn(['AC'], 'A', 'C');
    const changed = earn(['AB', 'BC'], 'A', 'C');
    expect(changed).toBeGreaterThan(direct * 0.7);
    expect(changed).toBeLessThan(direct * 1.1);
    // From B to A by way of C is no longer a trip than straight to A.
    expect(earn(['BCA'], 'B', 'A')).toBeLessThanOrEqual(earn(['BA'], 'B', 'A'));
  });

  it('ends where the bus is when the route changes, and nobody waits in vain', () => {
    const { w, at, buses } = towns('AB');
    runDays(w, 40);
    expect(at.A!.waiting.passengers! + at.B!.waiting.passengers!).toBeGreaterThan(0);
    w.setRoute(buses[0]!.id, [at.B!.id, at.C!.id]);
    runDays(w, 60);
    expect(at.A!.waiting.passengers).toBe(0);
    expect(buses[0]!.riders!.every((r) => r.off !== at.A!.id)).toBe(true);
    consistent(w);
  });

  it('follows stations that become one, also back again', () => {
    const { w, at } = towns('AB');
    runDays(w, 40);
    const waiting = at.B!.waiting.passengers!;
    expect(w.placeStop(8 * W + 33, 'bus').ok).toBe(true);
    consistent(w);
    expect(w.undo()).toBe(true);
    runDays(w, 1);
    consistent(w);
    expect(w.stops.get(at.B!.id)!.waiting.passengers!).toBeGreaterThanOrEqual(waiting * 0.5);
  });
});

describe('saved games', () => {
  it('go on exactly the same', () => {
    const { w } = towns('AB', 'BC', 'ABC');
    runDays(w, 70);
    const again = loadGame(saveGameToString(w));
    runDays(w, 100);
    runDays(again, 100);
    expect(again.vehicles).toEqual(w.vehicles);
    expect([...again.stops.values()]).toEqual([...w.stops.values()]);
    expect(again.finance).toEqual(w.finance);
  });

  it('from before there were destinations keep their passengers', () => {
    const { w } = towns('AB', 'BC');
    runDays(w, 45);
    const file = JSON.parse(saveGameToString(w));
    delete file.world.travelRng;
    for (const [, s] of file.world.stops.$map) delete s.bound;
    for (const v of file.world.vehicles) delete v.riders;
    const old = loadGame(file);
    const before = [...old.stops.values()].reduce((n, s) => n + (s.waiting.passengers ?? 0), 0);
    expect(before).toBeGreaterThan(0);
    const aboard = old.vehicles.reduce((n, v) => n + v.load, 0);
    const paid = old.finance.thisYear.income;
    runDays(old, 1);
    expect([...old.stops.values()].reduce((n, s) => n + (s.waiting.passengers ?? 0), 0)).toBeGreaterThan(before * 0.5);
    runDays(old, 60);
    if (aboard > 0) expect(old.finance.thisYear.income).toBeGreaterThan(paid);
    consistent(old);
  });
});

describe('a station for buses and trains', () => {
  it('lets buses collect people for the train', () => {
    const map = flatMap(W, 24);
    for (const [x, y] of [[8, 5], [30, 5], [60, 5]] as const) addTown(map, x, y);
    const w = new World(map);
    for (const t of map.towns) t.population = 1000;
    w.finance.money = 1e7;
    // Bus from town 0 to a station near town 1; train from there to town 2.
    w.buildRoad(row(map, 8, 4, 30));
    w.placeStop(8 * W + 6, 'bus');
    w.placeStop(8 * W + 28, 'bus');
    expect(w.placeStation(row(map, 9, 27, 29)).ok).toBe(true);
    const hub = w.stops.get(w.stopAt[8 * W + 28]!)!;
    expect(hub.kinds).toContain('rail');
    w.buildRail(row(map, 9, 29, 62));
    expect(w.placeStation(row(map, 9, 59, 61)).ok).toBe(true);
    w.placeDepot(9 * W + 12);
    expect(w.placeDepot(10 * W + 40, 'rail').ok).toBe(true);
    const [road, rail] = [...w.depots.values()];
    const bus = w.buyVehicle(road!.id, 'bus')!;
    const train = w.buyTrain(rail!.id, 'passengers', 3)!;
    const [first, last] = [w.stopAt[8 * W + 6]!, w.stopAt[9 * W + 60]!];
    expect(w.setRoute(bus.id, [first, hub.id]).ok).toBe(true);
    expect(w.setRoute(train.id, [hub.id, last]).ok).toBe(true);
    let seen = false;
    for (let d = 0; d < 150; d++) {
      runDays(w, 1);
      seen ||= train.riders?.some((r) => r.home === 0) === true;
    }
    expect(seen).toBe(true);
    consistent(w);
  });
});
