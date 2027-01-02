import { describe, expect, it } from 'vitest';
import { findRoadPath } from '../src/sim/pathfinding.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { RoadOwner } from '../src/sim/constants.ts';
import { isWarehouse, planWarehouse } from '../src/sim/warehouses.ts';
import { World } from '../src/sim/world.ts';
import { addIndustry, flatMap, row } from './helpers.ts';

const W = 40;
const at = (x: number, y: number): number => y * W + x;

/** A road on y = 10 with a mine near one end and a power station near the other. */
function world(): World {
  const map = flatMap(W, 24);
  addIndustry(map, 'coal_mine', 5, 6);
  addIndustry(map, 'power_station', 32, 6);
  const w = new World(map);
  w.finance.money = 1e7;
  expect(w.buildRoad(row(map, 10, 1, 38)).ok).toBe(true);
  return w;
}
const build = (w: World, x: number, y = 9): void => {
  const r = w.placeWarehouse(at(x, y));
  expect(r.reason !== undefined && !r.ok ? r.reason : 'ok').toBe('ok');
};
const stop = (w: World, x: number, y = 9) => w.stops.get(w.stopAt[at(x, y)]!)!;

describe('warehouses', () => {
  it('stand beside the road with one way in and reach what is near', () => {
    const w = world();
    const before = w.finance.money;
    build(w, 6);
    expect(before - w.finance.money).toBe(800);
    expect(isWarehouse(w, at(6, 9))).toBe(true);
    expect(w.roads[at(6, 9)]).toBe(4);
    expect(stop(w, 6).industries).toEqual([0]);
    // Nothing drives through it.
    expect(findRoadPath(w.roads, W, 24, at(1, 10), at(38, 10))).toHaveLength(38);
  });

  it('go beside the road when the road itself is tapped', () => {
    const w = world();
    const plan = planWarehouse(w, at(6, 10));
    expect('reason' in plan).toBe(false);
    expect(w.placeWarehouse(at(6, 10)).ok).toBe(true);
    expect([at(6, 9), at(6, 11)].some((i) => isWarehouse(w, i))).toBe(true);
    expect(w.stopAt[at(6, 10)]).toBe(-1);
  });

  it('need a road next to them and free land', () => {
    const w = world();
    expect(w.placeWarehouse(at(20, 5)).reason).toBe('Warehouses must be next to a road');
    build(w, 20);
    expect(w.placeWarehouse(at(20, 9)).reason).toBe('There is already a stop here');
    // Another warehouse is no way in, for a warehouse or a depot.
    expect(w.placeWarehouse(at(20, 8)).ok).toBe(false);
    expect(w.placeDepot(at(20, 8)).ok).toBe(false);
    expect(w.buildRoad([at(20, 7), at(20, 8), at(20, 9)]).reason).toBe('A warehouse is in the way');
  });

  it('become one station side by side, with room for two more trucks each', () => {
    const w = world();
    build(w, 6);
    build(w, 7);
    build(w, 8);
    expect(w.stops.size).toBe(1);
    expect(stop(w, 7).sheds).toEqual([at(6, 9), at(7, 9), at(8, 9)]);
    build(w, 32);
    expect(w.placeDepot(at(20, 9)).ok).toBe(true);
    const ids = [stop(w, 6).id, stop(w, 32).id];
    for (let k = 0; k < 8; k++) {
      const v = w.buyVehicle(0, 'truck', 'coal')!;
      w.setRoute(v.id, [{ stopId: ids[0]!, fullLoad: true }, { stopId: ids[1]!, fullLoad: false }]);
    }
    let [most, all] = [0, 0];
    for (let k = 0; k < 30 * 200; k++) {
      w.step();
      const here = [6, 7, 8].map((x) => w.loadersAt(at(x, 9)));
      most = Math.max(most, ...here);
      all = Math.max(all, here.reduce((a, b) => a + b));
    }
    expect(most).toBe(2);
    expect(all).toBeGreaterThan(2);
    expect(w.vehicles.some((v) => v.log !== undefined && v.arrivals > 2)).toBe(true);
  });

  it('take in trucks that already queue when the hall gets bigger', () => {
    const w = world();
    build(w, 8);
    build(w, 32);
    expect(w.placeDepot(at(20, 9)).ok).toBe(true);
    const ids = [stop(w, 8).id, stop(w, 32).id];
    for (let k = 0; k < 6; k++) w.setRoute(w.buyVehicle(0, 'truck', 'coal')!.id, [{ stopId: ids[0]!, fullLoad: true }, { stopId: ids[1]!, fullLoad: false }]);
    // Nothing to load, so the first two stay and the others wait on the road.
    for (let k = 0; k < 30 * 40; k++) {
      stop(w, 8).waiting = {};
      w.step();
    }
    expect(w.loadersAt(at(8, 9))).toBe(2);
    expect(w.vehicles.filter((v) => v.loadingAt >= 0)).toHaveLength(2);
    build(w, 9);
    for (let k = 0; k < 30 * 10; k++) {
      stop(w, 8).waiting = {};
      w.step();
    }
    expect(w.loadersAt(at(9, 9))).toBe(2);
  });

  it('can be taken away one at a time, and with them their way in', () => {
    const w = world();
    build(w, 6);
    build(w, 7);
    expect(w.demolish([at(6, 9)]).ok).toBe(true);
    expect(stop(w, 7).sheds).toEqual([at(7, 9)]);
    expect(w.roads[at(6, 9)]).toBe(0);
    expect(w.roads[at(6, 10)]).toBe(10);
    // Without the road in front it goes as well.
    expect(w.demolish([at(7, 10)]).ok).toBe(true);
    expect(w.stops.size).toBe(0);
    expect(w.roads[at(7, 9)]).toBe(0);
    expect(w.roadOwner[at(7, 9)]).toBe(RoadOwner.None);
  });

  it('survive undo and saving, next to the loading bays of older games', () => {
    const w = world();
    expect(w.placeStop(at(6, 10), 'truck').ok).toBe(true);
    build(w, 6);
    expect(w.stops.size).toBe(1);
    expect(stop(w, 6).sheds).toEqual([at(6, 9)]);
    build(w, 7);
    w.undo();
    expect(stop(w, 6).sheds).toEqual([at(6, 9)]);
    expect(w.stopAt[at(7, 9)]).toBe(-1);
    const copy = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
    expect(isWarehouse(copy, at(6, 9))).toBe(true);
    expect(isWarehouse(copy, at(6, 10))).toBe(false);
  });
});
