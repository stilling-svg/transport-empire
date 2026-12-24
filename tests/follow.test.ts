import { describe, expect, it } from 'vitest';
import { middleOf } from '../src/render/vehiclePath.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { addTown, flatMap, row } from './helpers.ts';

const W = 24;

/** The longest way the point the camera follows moves in one tick, in tiles. */
function longestStep(w: World, v: Vehicle, layer: Uint8Array, ticks: number): number {
  const way = { layer, width: W, heights: w.level, tunnelHeight: w.tunnelHeight };
  let before = middleOf(v, way);
  let longest = 0;
  for (let t = 0; t < ticks; t++) {
    w.step();
    const now = middleOf(v, way);
    expect(Number.isFinite(now.x + now.y + now.h)).toBe(true);
    if (v.state !== 'servicing') longest = Math.max(longest, Math.hypot(now.x - before.x, now.y - before.y));
    before = now;
  }
  return longest;
}

describe('the point the camera follows', () => {
  const world = (): World => {
    const map = flatMap(W, W);
    addTown(map, 5, 5, 1500);
    addTown(map, 18, 5, 1500);
    const w = new World(map);
    w.finance.money = 1e6;
    return w;
  };

  it('moves smoothly with a train, also when it turns round at a station', () => {
    const w = world();
    expect(w.placeStation(row(w.map, 9, 3, 6)).ok).toBe(true);
    expect(w.placeStation(row(w.map, 9, 15, 18)).ok).toBe(true);
    expect(w.buildRail(row(w.map, 9, 6, 15)).ok).toBe(true);
    expect(w.placeDepot(10 * W + 10, 'rail').ok).toBe(true);
    const v = w.buyTrain([...w.depots.keys()][0]!, 'passengers', 5)!;
    w.setRoute(v.id, [...w.stops.keys()]);
    for (let t = 0; t < 600; t++) w.step();
    const arrivals = v.arrivals;
    const step = longestStep(w, v, w.rails, 30 * 60);
    expect(v.arrivals).toBeGreaterThan(arrivals + 1);
    expect(step).toBeLessThan(1);
  });

  it('is on the map for a vehicle that waits in its depot', () => {
    const w = world();
    expect(w.buildRail(row(w.map, 9, 6, 15)).ok).toBe(true);
    expect(w.placeDepot(10 * W + 10, 'rail').ok).toBe(true);
    const v = w.buyTrain([...w.depots.keys()][0]!, 'coal', 3)!;
    const p = middleOf(v, { layer: w.rails, width: W, heights: w.level });
    expect(Math.hypot(p.x - 10.5, p.y - 10.5)).toBeLessThan(1);
  });
});
