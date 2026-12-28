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
    expect(progress(w)).toBe(9); // the step about the railway is only text
    runDays(w, 90);
    expect(truck.arrivals).toBeGreaterThan(1);

    // The railway: a station at each end, track, a depot and a train.
    expect(w.placeStation(row(m, 28, 9, 11)).ok).toBe(true);
    expect(progress(w)).toBe(9);
    expect(w.placeStation(row(m, 28, 26, 28)).ok).toBe(true);
    expect(progress(w)).toBe(10);
    expect(w.buildRail(row(m, 28, 11, 26)).ok).toBe(true);
    expect(progress(w)).toBe(11);
    expect(w.placeDepot(29 * W + 13, 'rail').ok).toBe(true);
    expect(progress(w)).toBe(12);
    const stations = [...w.stops.values()].filter((s) => s.kinds[0] === 'rail').map((s) => s.id);
    const depot = [...w.depots.values()].find((d) => d.kind === 'rail')!;
    const train = w.buyTrain(depot.id, 'coal', 3)!;
    expect(w.setRoute(train.id, stations).ok).toBe(true);
    expect(progress(w)).toBe(13);
    runDays(w, 60);
    expect(progress(w)).toBe(14);

    // A passing track and a second train; both keep going, and the player still has money.
    expect(w.buildSiding(row(m, 28, 16, 22)).ok).toBe(true);
    expect(progress(w)).toBe(15);
    expect(w.copyVehicle(train.id, 1).ok).toBe(true);
    expect(progress(w)).toBe(TUTORIAL_STEPS.length);
    expect(w.money).toBeGreaterThan(0);
    const before = train.arrivals;
    runDays(w, 200);
    expect(train.arrivals).toBeGreaterThan(before + 4);
    expect(w.vehicles.at(-1)!.arrivals).toBeGreaterThan(4);
  });
});
