import { describe, expect, it } from 'vitest';
import { Occupant } from '../src/mapgen/types.ts';
import { loadGame, saveGame, type SaveFile } from '../src/sim/save.ts';
import { MAX_STATION_TILES, hasKind, tilesOf } from '../src/sim/stations.ts';
import type { Stop } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { addIndustry, flatMap, row } from './helpers.ts';

const W = 40;
const at = (x: number, y: number): number => y * W + x;

function town(map: ReturnType<typeof flatMap>, name: string, x: number, y: number): void {
  const id = map.towns.length;
  map.towns.push({ id, name, x, y, population: 800 });
  // The houses lie away from the middle, whose streets would get in the way.
  for (const [dx, dy] of [[1, -4], [2, -4], [1, -5]] as const) {
    map.occupant[at(x + dx, y + dy)] = Occupant.Town;
    map.occupantId[at(x + dx, y + dy)] = id;
  }
}

/** A long road on y = 10 and a railway on y = 11 below it, with towns near both ends. */
function world(): World {
  const map = flatMap(W, 24);
  town(map, 'Ashby', 4, 17);
  town(map, 'Brook', 32, 17);
  const w = new World(map);
  w.finance.money = 1e7;
  expect(w.buildRoad(row(map, 10, 1, 38)).ok).toBe(true);
  expect(w.buildRail(row(map, 11, 1, 38)).ok).toBe(true);
  return w;
}
const stopAt = (w: World, x: number, y = 10): Stop => w.stops.get(w.stopAt[at(x, y)]!)!;
const steps = (w: World, n: number, each?: () => void): void => {
  for (let k = 0; k < n; k++) {
    w.step();
    each?.();
  }
};

describe('joining stops into stations', () => {
  it('makes one station of stops side by side that reaches what both reach', () => {
    const map = flatMap(W, 24);
    addIndustry(map, 'coal_mine', 5, 7);
    addIndustry(map, 'farm', 13, 7);
    const w = new World(map);
    w.finance.money = 1e6;
    w.buildRoad(row(map, 10, 1, 38));
    w.placeStop(at(9, 10), 'truck');
    expect(stopAt(w, 9).industries).toEqual([0]);
    const res = w.placeStop(at(10, 10), 'truck');
    expect(res).toMatchObject({ ok: true, cost: 800 });
    expect(w.stops.size).toBe(1);
    expect(stopAt(w, 9)).toBe(stopAt(w, 10));
    expect(stopAt(w, 9).industries).toEqual([0, 1]);
  });

  it('keeps stops with a gap between them apart', () => {
    const w = world();
    w.placeStop(at(5, 10));
    w.placeStop(at(7, 10));
    expect(w.stops.size).toBe(2);
  });

  it('joins bus stops, loading bays and platforms', () => {
    const w = world();
    w.placeStop(at(5, 10), 'bus');
    w.placeStop(at(6, 10), 'truck');
    expect(w.placeStation(row(w.map, 11, 5, 8)).ok).toBe(true);
    expect(w.stops.size).toBe(1);
    const s = stopAt(w, 5);
    expect(s.name).toBe('Ashby Station');
    expect([tilesOf(s, 'bus').length, tilesOf(s, 'truck').length, tilesOf(s, 'rail').length]).toEqual([1, 1, 4]);
    expect(w.longestPlatform(s)).toBe(4);
    for (const m of ['bus', 'truck', 'train'] as const) expect(w.stopFits(s.id, m)).toBe(true);
  });

  it('joins two stations when the gap between them is filled', () => {
    const w = world();
    for (const x of [5, 7, 33]) w.placeStop(at(x, 10));
    w.placeDepot(at(20, 9));
    const [a, b, c] = [5, 7, 33].map((x) => stopAt(w, x).id) as [number, number, number];
    const v = w.buyVehicle(0, 'bus')!;
    w.setRoute(v.id, [b, c]);
    stopAt(w, 7).waiting.passengers = 30;
    stopAt(w, 5).waiting.passengers = 12;
    w.placeStop(at(6, 10));
    expect(w.stops.size).toBe(2);
    expect(stopAt(w, 7).id).toBe(a);
    expect(stopAt(w, 7).waiting.passengers).toBe(42);
    expect(v.orders.map((o) => o.stopId)).toEqual([a, c]);

    // Undo gives back the two stops, their passengers and the route.
    expect(w.undo()).toBe(true);
    expect(w.stops.size).toBe(3);
    expect(v.orders.map((o) => o.stopId)).toEqual([b, c]);
    expect(stopAt(w, 7).waiting.passengers).toBe(30);
    expect(stopAt(w, 5).waiting.passengers).toBe(12);
  });

  it('does not grow past the largest size', () => {
    const w = world();
    for (let x = 1; x <= MAX_STATION_TILES; x++) expect(w.placeStop(at(x, 10)).ok).toBe(true);
    const res = w.placeStop(at(MAX_STATION_TILES + 1, 10));
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('too big');
    expect(w.placeStop(at(MAX_STATION_TILES + 2, 10)).ok).toBe(true);
    expect(w.stops.size).toBe(2);
  });

  it('lets a station lose parts and routes that need them', () => {
    const w = world();
    w.placeStop(at(5, 10), 'bus');
    w.placeStation(row(w.map, 11, 5, 6));
    w.placeStop(at(33, 10), 'bus');
    w.placeDepot(at(20, 9));
    const v = w.buyVehicle(0, 'bus')!;
    w.setRoute(v.id, [stopAt(w, 5).id, stopAt(w, 33).id]);
    steps(w, 5);
    w.demolish([at(5, 10)]);
    const s = stopAt(w, 5, 11);
    expect(hasKind(s, 'bus')).toBe(false);
    expect(s.tiles.length).toBe(2);
    expect(v.orders.length).toBe(1);
    expect(v.state).toBe('idle');
  });
});

describe('older saves', () => {
  /** A game saved before stations could join, with two bus stops side by side. */
  function oldSave(): SaveFile {
    const w = world();
    for (const x of [5, 6, 33]) w.placeStop(at(x, 10));
    w.placeDepot(at(20, 9));
    const s = stopAt(w, 5);
    const other: Stop = { ...s, id: 90, tile: at(6, 10), tiles: [at(6, 10)], waiting: { passengers: 7 }, name: 'Ashby 9' };
    s.tiles = [at(5, 10)];
    w.stops.set(90, other);
    w.stopAt[at(6, 10)] = 90;
    for (const st of w.stops.values()) {
      delete (st as Partial<Stop>).kinds;
      (st as Stop & { kind: string }).kind = 'bus';
    }
    return { ...saveGame(w), version: 2 };
  }

  it('load with the stops as they were, and can join them', () => {
    const w = loadGame(oldSave());
    expect([...w.stops.values()].map((s) => s.kinds)).toEqual([['bus'], ['bus'], ['bus']]);
    const a = stopAt(w, 5).id;
    const v = w.buyVehicle(0, 'bus')!;
    w.setRoute(v.id, [90, stopAt(w, 33).id]);
    expect(w.joinable(90).map((s) => s.id)).toEqual([a]);
    expect(w.joinStations(90)).toMatchObject({ ok: true, cost: 0 });
    expect(stopAt(w, 6).id).toBe(a);
    expect(stopAt(w, 6).tiles.length).toBe(2);
    expect(stopAt(w, 6).waiting.passengers).toBe(7);
    expect(v.orders[0]!.stopId).toBe(a);
    expect(w.joinStations(a).ok).toBe(false);
  });
});

describe('using a big station', () => {
  it('spreads road vehicles over its stops', () => {
    const w = world();
    for (const x of [5, 6, 7, 33, 34, 35]) w.placeStop(at(x, 10));
    w.placeDepot(at(20, 9));
    const [a, b] = [stopAt(w, 5).id, stopAt(w, 33).id];
    for (let k = 0; k < 6; k++) w.setRoute(w.buyVehicle(0, 'bus')!.id, [{ stopId: a, fullLoad: true }, { stopId: b, fullLoad: false }]);
    let together = 0;
    const used = new Set<number>();
    steps(w, 4000, () => {
      let n = 0;
      for (const x of [5, 6, 7]) {
        const here = w.loadersAt(at(x, 10));
        expect(here).toBeLessThanOrEqual(2);
        if (here) used.add(x);
        n += here;
      }
      together = Math.max(together, n);
    });
    expect(used.size).toBe(3);
    expect(together).toBeGreaterThan(2);
  });

  it('shares passengers between buses and trains', () => {
    const w = world();
    w.placeStop(at(5, 10));
    w.placeStation(row(w.map, 11, 5, 6));
    w.placeStop(at(33, 10));
    w.placeStation(row(w.map, 11, 33, 34));
    w.placeDepot(at(20, 9));
    w.placeDepot(at(20, 12), 'rail');
    const [a, b] = [stopAt(w, 5).id, stopAt(w, 33).id];
    expect(w.stops.size).toBe(2);
    const bus = w.buyVehicle(0, 'bus')!;
    const train = w.buyTrain(1, 'passengers', 2)!;
    expect(w.setRoute(bus.id, [a, b]).ok).toBe(true);
    expect(w.setRoute(train.id, [a, b]).ok).toBe(true);
    const income = { bus: 0, train: 0 };
    steps(w, 6000, () => {
      income.bus = Math.max(income.bus, bus.profitThisYear);
      income.train = Math.max(income.train, train.profitThisYear);
    });
    expect(income.bus).toBeGreaterThan(0);
    expect(income.train).toBeGreaterThan(0);
  });
});
