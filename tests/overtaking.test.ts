import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { loadGame, saveGameToString } from '../src/sim/save.ts';
import { col, flatMap, row } from './helpers.ts';

const W = 50;

/** A long road with a stop for buses and one for trucks near each end. */
function road(change: (w: World) => void = () => {}): World {
  const w = new World(flatMap(W, 16));
  w.finance.money = 5_000_000;
  expect(w.buildRoad(row(w.map, 5, 1, 48)).ok).toBe(true);
  change(w);
  for (const [x, kind] of [[3, 'bus'], [5, 'truck'], [44, 'truck'], [46, 'bus']] as const) expect(w.placeStop(5 * W + x, kind).ok).toBe(true);
  return w;
}

/** A vehicle in the middle of the road at `x`, driving east (or west). */
function put(w: World, model: 'bus' | 'van' | 'truck', x: number, west = false): Vehicle {
  if (w.vehicles.length % 8 === 0) expect(w.placeDepot((w.vehicles.length === 0 ? 6 : 4) * W + 2).ok).toBe(true);
  const depot = [...w.depots.values()].pop()!;
  const v = w.buyVehicle(depot.id, model, model === 'truck' ? 'coal' : undefined)!;
  const stops = [...w.stops.values()].filter((s) => s.kinds.includes(model === 'truck' ? 'truck' : 'bus')).map((s) => s.id);
  w.setRoute(v.id, west ? [...stops].reverse() : stops);
  const y = 5 * W;
  const end = w.stops.get(stops[west ? 0 : 1]!)!.tile;
  v.orderIndex = v.orders.findIndex((o) => o.stopId === w.stops.get(stops[west ? 0 : 1]!)!.id);
  v.path = row(w.map, 5, x, end - y);
  v.pathIndex = 0;
  v.tile = v.path[0]!;
  v.progress = 0;
  v.state = 'driving';
  v.reliability = 1;
  return v;
}

const at = (v: Vehicle): number => (v.tile % W) + v.progress * Math.sign((v.path[v.pathIndex + 1] ?? v.tile) - v.tile);

/** Steps the world and checks that nobody drives through anybody. Returns who overtook. */
function drive(w: World, days: number, until: () => boolean = () => false): Set<number> {
  const passed = new Set<number>();
  for (let t = 0; t < days * TICKS_PER_DAY && !until(); t++) {
    w.step();
    const moving = w.vehicles.filter((v) => v.state === 'driving' && v.tile >= 5 * W && v.tile < 6 * W);
    for (const v of moving) if (v.passing) passed.add(v.id);
    // Which side of the road each is on, seen from above.
    const side = (v: Vehicle): number => Math.sign(v.path[v.pathIndex + 1]! - v.tile) * (v.passing ? -1 : 1);
    for (const a of moving) {
      for (const b of moving) {
        if (a.id < b.id && side(a) === side(b)) expect(Math.abs(at(a) - at(b))).toBeGreaterThan(0.4);
      }
    }
  }
  return passed;
}

describe('overtaking', () => {
  it('lets a van pass a slower truck and go back to its own lane', () => {
    const w = road();
    const truck = put(w, 'truck', 11);
    const van = put(w, 'van', 9);
    const passed = drive(w, 10);
    expect([...passed]).toEqual([van.id]);
    expect(at(van)).toBeGreaterThan(at(truck) + 0.5);
    expect(van.passing).toBeUndefined();
  });

  it('does not let equally fast vehicles overtake', () => {
    const w = road();
    put(w, 'truck', 11);
    put(w, 'truck', 10);
    expect(drive(w, 10).size).toBe(0);
  });

  it('passes a broken-down vehicle, one after the other', () => {
    const w = road();
    const broken = put(w, 'truck', 20);
    broken.brokenTicks = 8 * TICKS_PER_DAY;
    const others = [put(w, 'truck', 17), put(w, 'truck', 16), put(w, 'bus', 15)];
    const passed = drive(w, 8);
    expect(passed.size).toBe(3);
    for (const v of others) expect(at(v)).toBeGreaterThan(21);
  });

  it('passes a line of trucks in one go when there is no gap between them', () => {
    const w = road();
    const trucks = [put(w, 'truck', 14), put(w, 'truck', 13)];
    trucks[1]!.progress = 0.45;
    const van = put(w, 'van', 11);
    drive(w, 11);
    expect(at(van)).toBeGreaterThan(at(trucks[0]!));
  });

  it('waits for oncoming traffic, and oncoming traffic never meets it head-on', () => {
    const w = road();
    const broken = put(w, 'truck', 20);
    broken.brokenTicks = 12 * TICKS_PER_DAY;
    const bus = put(w, 'bus', 18);
    for (let x = 22; x <= 40; x += 2) put(w, 'truck', x, true);
    drive(w, 3);
    expect(at(bus)).toBeLessThan(20);
    expect(drive(w, 9).has(bus.id)).toBe(true);
    expect(at(bus)).toBeGreaterThan(20);
  });

  it.each<[string, (w: World) => void]>([
    ['junctions', (w) => { for (let x = 9; x < 42; x += 3) w.buildRoad(col(w.map, x, 5, 7)); }],
    ['level crossings', (w) => { for (let x = 9; x < 42; x += 3) w.buildRail(col(w.map, x, 3, 7)); }],
  ])('does not pull out to pass a moving truck where there are %s', (_, change) => {
    const w = road(change);
    put(w, 'truck', 11);
    put(w, 'van', 9);
    expect(drive(w, 9).size).toBe(0);
  });

  it('works on a diagonal road too', () => {
    const w = new World(flatMap(40, 40));
    w.finance.money = 5_000_000;
    const path = [2 * 40 + 2];
    for (let k = 0; k < 60; k++) path.push(path[k]! + (k < 4 || k > 55 || k % 2 === 0 ? 1 : 40));
    expect(w.buildRoad(path).ok).toBe(true);
    expect(w.placeStop(path[1]!, 'bus').ok && w.placeStop(path[59]!, 'bus').ok).toBe(true);
    expect(w.placeDepot(path[2]! - 40).ok).toBe(true);
    const stops = [...w.stops.keys()];
    const [slow, van] = (['bus', 'van'] as const).map((m) => w.buyVehicle([...w.depots.keys()][0]!, m)!);
    for (const v of [slow!, van!]) {
      w.setRoute(v.id, stops);
      Object.assign(v, { orderIndex: 1, path: path.slice(1, 60), pathIndex: v === slow ? 8 : 6, tile: path[v === slow ? 9 : 7], progress: 0, state: 'driving', reliability: 1 });
    }
    slow!.brokenTicks = 6 * TICKS_PER_DAY;
    for (let t = 0; t < 5 * TICKS_PER_DAY; t++) w.step();
    expect(van!.pathIndex).toBeGreaterThan(slow!.pathIndex + 1);
    expect(van!.passing).toBeUndefined();
  });

  it('does not break down in the wrong lane', () => {
    const w = road();
    put(w, 'truck', 11);
    const van = put(w, 'van', 9);
    drive(w, 10, () => van.passing !== undefined);
    van.reliability = 0;
    while (van.passing) {
      w.step();
      expect(van.brokenTicks > 0 && van.passing !== undefined).toBe(false);
    }
  });

  it('gives a loaded game the same future, also in the middle of overtaking', () => {
    const w = road();
    put(w, 'truck', 11);
    const van = put(w, 'van', 9);
    drive(w, 10, () => van.passing !== undefined);
    expect(van.passing).toBeDefined();
    const again = loadGame(saveGameToString(w));
    drive(w, 20);
    drive(again, 20);
    expect(again.vehicles).toEqual(w.vehicles);
  });

  it('keeps busy traffic with breakdowns moving for years', () => {
    const w = road();
    for (let k = 0; k < 8; k++) {
      const v = put(w, (['truck', 'bus', 'van'] as const)[k % 3]!, 8 + k * 2, k % 2 === 1);
      v.reliability = 0.2;
    }
    let passes = 0;
    const before = new Map<number, boolean>();
    for (let t = 0; t < 3 * 360 * TICKS_PER_DAY; t++) {
      w.step();
      for (const v of w.vehicles) {
        if (v.passing && !before.get(v.id)) passes++;
        before.set(v.id, v.passing !== undefined);
        if (v.passing) expect(v.passing.ticks).toBeLessThan(12 * TICKS_PER_DAY);
      }
    }
    expect(passes).toBeGreaterThan(20);
    for (const v of w.vehicles) expect(v.arrivals).toBeGreaterThan(30);
  });
});
