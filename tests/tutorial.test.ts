import { describe, expect, it } from 'vitest';
import { tutorialMap } from '../src/mapgen/tutorialMap.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { TUTORIAL_STEPS } from '../src/sim/tutorial.ts';
import { World } from '../src/sim/world.ts';
import { col, row } from './helpers.ts';

const runDays = (w: World, days: number): void => {
  for (let t = 0; t < days * TICKS_PER_DAY; t++) w.step();
};

/** Index of the first step that is not done yet (info steps count as done). */
function progress(w: World): number {
  let k = 0;
  while (k < TUTORIAL_STEPS.length && (TUTORIAL_STEPS[k]!.done?.(w) ?? true)) k++;
  return k;
}

describe('tutorial', () => {
  it('can be played through, each step finishing in turn', () => {
    const w = new World(tutorialMap());
    const m = w.map;
    const W = m.width;
    expect(w.money).toBe(300000); // Easy
    expect(progress(w)).toBe(1);

    // Road along y = 13 between the towns' southern streets... first find where streets are.
    const road = row(m, 13, 9, 30);
    expect(w.buildRoad(road).ok).toBe(true);
    expect(progress(w)).toBe(2);

    expect(w.placeStop(13 * W + 13, 'bus').ok).toBe(true);
    expect(w.placeStop(13 * W + 26, 'bus').ok).toBe(true);
    expect(progress(w)).toBe(3);

    expect(w.placeDepot(14 * W + 22).ok).toBe(true);
    expect(progress(w)).toBe(4);

    const bus = w.buyVehicle(0, 'bus')!;
    expect(w.setRoute(bus.id, [...w.stops.keys()]).ok).toBe(true);
    expect(progress(w)).toBe(5);
    runDays(w, 60);
    expect(progress(w)).toBe(6);

    // Coal: road down from the depot road to the mine and plant, bays by each.
    expect(w.buildRoad(row(m, 24, 7, 31)).ok).toBe(true);
    expect(w.buildRoad(col(m, 20, 13, 24)).ok).toBe(true);
    expect(w.placeStop(24 * W + 9, 'truck').reason ?? 'ok').toBe('ok');
    expect(w.placeStop(24 * W + 29, 'truck').ok).toBe(true);
    expect(progress(w)).toBe(7);

    const truck = w.buyVehicle(0, 'truck', 'coal')!;
    const bays = [...w.stops.values()].filter((s) => s.kinds[0] === 'truck').map((s) => s.id);
    expect(w.setRoute(truck.id, [{ stopId: bays[0]!, fullLoad: true }, bays[1]!]).ok).toBe(true);
    expect(progress(w)).toBe(TUTORIAL_STEPS.length);
    runDays(w, 90);
    expect(truck.arrivals).toBeGreaterThan(1);
  });
});
