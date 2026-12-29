import { beforeEach, describe, expect, it } from 'vitest';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { LOCOS, WAGONS } from '../src/sim/trains.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { addTown, flatMap, row } from './helpers.ts';

/** Two towns joined by a railway along row 9, with a depot. */
function scene(): { w: World; a: number; b: number; depot: number } {
  const map = flatMap(48, 16);
  addTown(map, 5, 5, 1200);
  addTown(map, 42, 5, 1200);
  const w = new World(map);
  w.finance.money = 1_000_000;
  expect(w.buildRail(row(map, 9, 3, 44)).ok).toBe(true);
  expect(w.placeStation(row(map, 9, 3, 6)).ok).toBe(true);
  expect(w.placeStation(row(map, 9, 41, 44)).ok).toBe(true);
  expect(w.placeDepot(10 * 48 + 20, 'rail').ok).toBe(true);
  return { w, a: w.stopAt[9 * 48 + 3]!, b: w.stopAt[9 * 48 + 41]!, depot: [...w.depots.keys()][0]! };
}

const run = (w: World, days: number, each?: () => void): void => {
  for (let k = 0; k < days * 30; k++) {
    w.step();
    each?.();
  }
};

describe('passenger trains with mail vans', () => {
  let s: ReturnType<typeof scene>;
  let v: Vehicle;
  beforeEach(() => {
    s = scene();
    v = s.w.buyTrain(s.depot, 'passengers', 4, 'kestrel', 1)!;
  });

  it('cost what their wagons cost and are as long as any train', () => {
    expect(v.wagons).toBe(4);
    expect(v.capacity).toBe(3 * WAGONS.passenger.capacity);
    expect(v.mail).toMatchObject({ wagons: 1, capacity: WAGONS.mail.capacity, load: 0 });
    expect(v.price).toBe(LOCOS.kestrel.price + 3 * WAGONS.passenger.price + WAGONS.mail.price);
    expect(s.w.trainDescription(v)).toContain('mail van');
  });

  it('always keep a coach, and only passenger trains get them', () => {
    const all = s.w.buyTrain(s.depot, 'passengers', 2, 'kestrel', 9)!;
    expect(all.mail!.wagons).toBe(1);
    expect(s.w.buyTrain(s.depot, 'coal', 3, 'kestrel', 2)!.mail).toBeUndefined();
    expect(s.w.buyTrain(s.depot, 'passengers', 3)!.mail).toBeUndefined();
  });

  it('deliver both and are paid for both', () => {
    expect(s.w.setRoute(v.id, [s.a, s.b]).ok).toBe(true);
    run(s.w, 200);
    expect(s.w.delivered.passengers).toBeGreaterThan(50);
    expect(s.w.delivered.mail).toBeGreaterThan(20);
    // The same train without mail earns less.
    const t = scene();
    t.w.setRoute(t.w.buyTrain(t.depot, 'passengers', 3)!.id, [t.a, t.b]);
    run(t.w, 200);
    expect(t.w.delivered.mail).toBeUndefined();
    expect(s.w.vehicles[0]!.profitThisYear).toBeGreaterThan(t.w.vehicles[0]!.profitThisYear);
  });

  it('do not wait for mail when they wait for a full load', () => {
    v = s.w.buyTrain(s.depot, 'passengers', 5, 'kestrel', 4)!;
    s.w.setRoute(v.id, [{ stopId: s.a, fullLoad: true }, { stopId: s.b, fullLoad: false }]);
    let left = false;
    run(s.w, 150, () => {
      if (v.state === 'driving' && v.load === v.capacity && v.mail!.load < v.mail!.capacity) left = true;
    });
    expect(left).toBe(true);
  });

  it('get and lose mail vans at the depot', () => {
    const plain = s.w.buyTrain(s.depot, 'passengers', 3)!;
    const money = s.w.finance.money;
    expect(s.w.changeWagons(plain.id, 5, 'passengers', 2).ok).toBe(true);
    expect(money - s.w.finance.money).toBe(2 * WAGONS.mail.price);
    expect(plain).toMatchObject({ wagons: 5, capacity: 3 * WAGONS.passenger.capacity, mail: { wagons: 2 } });
    expect(plain.pendingMail).toBeUndefined();
    // Other cargo: no mail vans.
    expect(s.w.changeWagons(plain.id, 5, 'coal').ok).toBe(true);
    expect(plain.mail).toBeUndefined();
    expect(plain.price).toBe(LOCOS.kestrel.price + 5 * WAGONS.open.price);
  });

  it('change on the way through the depot, and the plan can be called off', () => {
    s.w.setRoute(v.id, [s.a, s.b]);
    run(s.w, 5);
    expect(s.w.changeWagons(v.id, 5, 'passengers', 2).ok).toBe(true);
    expect(v).toMatchObject({ pendingWagons: 5, pendingMail: 2, wagons: 4 });
    expect(s.w.changeWagons(v.id, 4, 'passengers', 1).ok).toBe(true);
    expect(v.pendingMail).toBeUndefined();
    s.w.changeWagons(v.id, 5, 'passengers', 2);
    run(s.w, 60);
    expect(v).toMatchObject({ wagons: 5, mail: { wagons: 2 } });
  });

  it('are copied, saved and loaded with their mail', () => {
    s.w.setRoute(v.id, [s.a, s.b]);
    const [id] = s.w.copyVehicle(v.id, 1).ids;
    const copy = s.w.vehicles.find((x) => x.id === id)!;
    expect(copy.mail!.wagons).toBe(1);
    expect(copy.price).toBe(v.price);
    run(s.w, 40);
    const back = loadGame(JSON.parse(JSON.stringify(saveGame(s.w))));
    run(back, 60);
    run(s.w, 60);
    expect(back.vehicles.map((x) => [x.tile, x.load, x.mail])).toEqual(s.w.vehicles.map((x) => [x.tile, x.load, x.mail]));
    expect(back.delivered).toEqual(s.w.delivered);
  });
});
