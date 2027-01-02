import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/mapgen/generator.ts';
import { RoadOwner, TICKS_PER_DAY } from '../src/sim/constants.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { MAX_WAGONS, WAGONS, inDepot, routeCarries, trainCapacity, trainLength, wagonChangeCost, wagonTypeFor } from '../src/sim/trains.ts';
import { World } from '../src/sim/world.ts';
import { buildCoalRailway } from './bot.ts';
import { addIndustry, col, flatMap, row } from './helpers.ts';

const runDays = (world: World, days: number): void => {
  for (let t = 0; t < days * TICKS_PER_DAY; t++) world.step();
};

const W = 32;

describe('track', () => {
  it('costs 200 per tile on grass', () => {
    const w = new World(flatMap(W, 16));
    const res = w.buildRail(row(w.map, 6, 2, 9));
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(8 * 200);
  });

  it('crosses a road at a right angle but not along it', () => {
    const w = new World(flatMap(W, 16));
    w.buildRoad(row(w.map, 5, 2, 12));
    expect(w.buildRail(col(w.map, 7, 2, 9)).ok).toBe(true);
    expect(w.planRail(row(w.map, 5, 3, 6)).ok).toBe(false);
    // A road across existing track works the same way.
    w.buildRail(row(w.map, 10, 2, 12));
    expect(w.planRoad(col(w.map, 5, 8, 12)).ok).toBe(true);
    expect(w.planRoad(row(w.map, 10, 4, 8)).ok).toBe(false);
  });

  it('crosses the end of a street and town streets in a generated map', () => {
    const w = new World(flatMap(W, 16));
    w.buildRoad(col(w.map, 7, 2, 6)); // the street ends at (7,6)
    const plan = w.planRail(row(w.map, 6, 2, 12));
    expect(plan.ok).toBe(true);
    expect(w.planRail(col(w.map, 7, 1, 4)).reason).toBe('Track cannot run along a road');
    // Real towns: every town street tile that has free land on both sides
    // across the street can be crossed.
    let crossable = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const g = new World(generateMap(`town-${seed}`, { size: 'medium' }));
      const { width } = g.map;
      for (let i = 0; i < g.roads.length; i++) {
        if (g.roads[i] === 0 || g.roadOwner[i] !== RoadOwner.Town) continue;
        const free = (j: number) => g.roads[j] === 0 && g.map.occupant[j] === 0 && g.map.water[j] === 0;
        if (free(i - 1) && free(i + 1) && g.planRail([i - 1, i, i + 1]).ok) crossable++;
        if (free(i - width) && free(i + width) && g.planRail([i - width, i, i + width]).ok) crossable++;
      }
    }
    expect(crossable).toBeGreaterThan(20);
  });

  it('cannot be too steep', () => {
    const map = flatMap(W, 16);
    map.heights[6 * W + 5] = 3;
    const w = new World(map);
    expect(w.planRail(row(map, 6, 2, 8)).ok).toBe(false);
  });
});

describe('stations', () => {
  it('need 2–6 tiles of straight track', () => {
    const w = new World(flatMap(W, 16));
    w.buildRail(row(w.map, 6, 1, 20));
    expect(w.placeStation(row(w.map, 6, 2, 2)).ok).toBe(false);
    expect(w.placeStation(row(w.map, 6, 2, 8)).ok).toBe(false);
    expect(w.placeStation(row(w.map, 6, 2, 4)).ok).toBe(true);
    expect(w.placeStation(row(w.map, 6, 3, 4)).ok).toBe(false); // already a platform
  });

  it('get one tile longer by dragging on from the platform, or by the marked tiles', () => {
    const w = new World(flatMap(W, 16));
    w.buildRail(row(w.map, 6, 1, 20));
    expect(w.placeStation(row(w.map, 6, 5, 7)).ok).toBe(true);
    const [stop] = [...w.stops.values()];
    // The drag starts on the platform itself: only the new tile is built and paid for.
    expect(w.placeStation(row(w.map, 6, 7, 8))).toMatchObject({ ok: true, cost: 1500 });
    expect(w.longestPlatform(stop!)).toBe(4);
    // The same the other way, over the whole platform.
    expect(w.placeStation(row(w.map, 6, 4, 8))).toMatchObject({ ok: true, cost: 1500 });
    expect(w.longestPlatform(stop!)).toBe(5);
    expect(w.stops.size).toBe(1);
    // The station itself knows where the next tile fits.
    const at = (x: number) => 6 * W + x;
    expect(w.extensions(stop!.id).tiles.sort((a, b) => a - b)).toEqual([at(3), at(9)]);
    expect(w.placeStation([at(9)]).ok).toBe(true);
    expect(w.longestPlatform(stop!)).toBe(6);
    // Full length: no more, and it says why.
    expect(w.extensions(stop!.id)).toMatchObject({ tiles: [], reason: 'Platforms can be at most 6 tiles long' });
  });

  it('can sit on the last tiles of a line', () => {
    const w = new World(flatMap(W, 16));
    w.buildRail(row(w.map, 6, 2, 12));
    expect(w.placeStation(row(w.map, 6, 2, 4)).ok).toBe(true);
    expect(w.placeStation(row(w.map, 6, 10, 12)).ok).toBe(true);
  });

  it('lay their own track when dragged past the end of a line', () => {
    const w = new World(flatMap(W, 16));
    w.finance.money = 1e6;
    w.buildRail(row(w.map, 6, 2, 10));
    const before = w.finance.money;
    const res = w.placeStation(row(w.map, 6, 10, 13)); // 1 tile of track + 3 new
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(3 * 200 + 4 * 1500);
    expect(before - w.finance.money).toBe(res.cost);
    for (let x = 10; x <= 13; x++) expect(w.rails[6 * W + x]).not.toBe(0);
    // Undo removes both the platform and the new track.
    expect(w.undo()).toBe(true);
    expect(w.rails[6 * W + 12]).toBe(0);
    expect(w.stopAt[6 * W + 11]).toBe(-1);
    // A platform on bare land is fine too, but not across a junction.
    expect(w.placeStation(row(w.map, 9, 2, 4)).ok).toBe(true);
    w.buildRail(col(w.map, 3, 6, 8));
    expect(w.placeStation(row(w.map, 6, 2, 4)).ok).toBe(false);
  });

  it('can be extended one tile at a time', () => {
    const w = new World(flatMap(W, 16));
    w.finance.money = 1e6;
    expect(w.placeStation([6 * W + 5]).ok).toBe(false); // a new station needs 2 tiles
    expect(w.placeStation(row(w.map, 6, 5, 6)).ok).toBe(true);
    // In line on bare land: track is laid and linked to the platform.
    const res = w.placeStation([6 * W + 7]);
    expect(res.ok).toBe(true);
    expect(res.cost).toBe(1500 + 200);
    expect(w.stops.size).toBe(1);
    const st = [...w.stops.values()][0]!;
    expect(st.tiles.length).toBe(3);
    expect(w.longestPlatform(st)).toBe(3);
    expect(w.placeStation([6 * W + 4]).ok).toBe(true);
    expect(w.longestPlatform(st)).toBe(4);
    // Beside the platform it needs its own track first.
    expect(w.placeStation([7 * W + 5]).ok).toBe(false);
    w.buildRail(row(w.map, 7, 3, 9));
    expect(w.placeStation([7 * W + 5]).ok).toBe(true);
    expect(st.tiles.length).toBe(5);
    // No longer than 6 tiles in line.
    expect(w.placeStation([6 * W + 8]).ok).toBe(true);
    expect(w.placeStation([6 * W + 9]).ok).toBe(true);
    expect(w.longestPlatform(st)).toBe(6);
    expect(w.placeStation([6 * W + 10]).reason).toBe('Platforms can be at most 6 tiles long');
    expect(w.placeStation([6 * W + 3]).ok).toBe(false);
  });

  it('let track start at the end of a platform', () => {
    const w = new World(flatMap(W, 16));
    expect(w.placeStation(row(w.map, 6, 5, 7)).ok).toBe(true);
    expect(w.planRail(row(w.map, 6, 7, 12)).ok).toBe(true);
    expect(w.planRail(row(w.map, 6, 2, 5)).ok).toBe(true);
    expect(w.planRail(col(w.map, 6, 6, 9)).ok).toBe(false); // not out of the side
  });

  it('join a parallel platform next to them', () => {
    const w = new World(flatMap(W, 16));
    w.buildRail(row(w.map, 6, 1, 20));
    w.buildRail(row(w.map, 7, 1, 20));
    w.placeStation(row(w.map, 6, 5, 8));
    w.placeStation(row(w.map, 7, 5, 8));
    expect(w.stops.size).toBe(1);
    expect([...w.stops.values()][0]!.tiles.length).toBe(8);
  });
});

/** A coal line: mine at the west end, power station at the east end. */
function coalLine(passing = false): World {
  const map = flatMap(W, 16);
  addIndustry(map, 'coal_mine', 2, 2);
  addIndustry(map, 'power_station', 20, 2);
  const w = new World(map);
  w.finance.money = 1e7;
  w.buildRail(row(map, 6, 1, 26));
  if (passing) {
    // A second track at the mine: (1,6)-(1,7)-...-(6,7)-(6,6)
    w.buildRail([6 * W + 1, 7 * W + 1]);
    w.buildRail(row(map, 7, 1, 6));
    w.buildRail([7 * W + 6, 6 * W + 6]);
    expect(w.placeStation(row(map, 7, 2, 5)).ok).toBe(true);
  }
  expect(w.placeStation(row(map, 6, 2, 5)).ok).toBe(true);
  expect(w.placeStation(row(map, 6, 20, 23)).ok).toBe(true);
  expect(w.placeDepot(5 * W + 12, 'rail').ok).toBe(true);
  return w;
}

const MINE = 0;

function stationIds(w: World): [number, number] {
  const ids = [...w.stops.keys()];
  const mine = ids.find((id) => w.stops.get(id)!.industries.includes(MINE))!;
  const plant = ids.find((id) => id !== mine)!;
  return [mine, plant];
}

describe('trains', () => {
  it('carry coal to the power station and earn money', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', 4)!;
    expect(t.capacity).toBe(120);
    expect(w.setRoute(t.id, [{ stopId: mine, fullLoad: true }, { stopId: plant, fullLoad: false }]).ok).toBe(true);
    runDays(w, 200);
    expect(w.delivered.coal ?? 0).toBeGreaterThan(100);
    expect(t.profitThisYear).toBeGreaterThan(0);
  });

  it('refuse a route with platforms shorter than the train', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', MAX_WAGONS)!;
    expect(trainLength(MAX_WAGONS)).toBeGreaterThan(4);
    expect(w.setRoute(t.id, [mine, plant]).ok).toBe(false);
  });

  it('share a single track without crashing or locking up', () => {
    const w = coalLine(true);
    const [mine, plant] = stationIds(w);
    const a = w.buyTrain(0, 'coal', 3)!;
    const b = w.buyTrain(0, 'coal', 3)!;
    for (const t of [a, b]) w.setRoute(t.id, [{ stopId: mine, fullLoad: false }, { stopId: plant, fullLoad: false }]);
    for (let k = 0; k < 365 * TICKS_PER_DAY; k++) {
      w.step();
      const taken = new Set<number>();
      for (const t of [a, b]) {
        if (t.state === 'servicing' || t.state === 'idle' || inDepot(w, t)) continue;
        for (const tile of [t.tile, ...t.trail]) {
          expect(taken.has(tile)).toBe(false);
          taken.add(tile);
        }
      }
    }
    expect(a.arrivals).toBeGreaterThanOrEqual(6);
    expect(b.arrivals).toBeGreaterThanOrEqual(6);
  });

  it('close level crossings for road traffic', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    // A road across the line at x = 14, with a bus shuttling over it.
    w.buildRoad(col(w.map, 14, 2, 12));
    w.placeStop(3 * W + 14, 'bus');
    w.placeStop(11 * W + 14, 'bus');
    w.placeDepot(3 * W + 15, 'road');
    const bus = w.buyVehicle(1, 'bus')!;
    const busStops = [...w.stops.values()].filter((s) => s.kinds[0] === 'bus').map((s) => s.id);
    w.setRoute(bus.id, busStops);
    const t = w.buyTrain(0, 'coal', 3)!;
    w.setRoute(t.id, [mine, plant]);
    const crossing = 6 * W + 14;
    for (let k = 0; k < 120 * TICKS_PER_DAY; k++) {
      w.step();
      const trainThere = t.tile === crossing || t.trail.includes(crossing);
      expect(trainThere && bus.tile === crossing).toBe(false);
    }
    expect(bus.arrivals).toBeGreaterThan(5);
    expect(t.arrivals).toBeGreaterThan(2);
  });

  /** A coal line with a road across it at x = 14, and trucks that queue for grain just behind the crossing. */
  const busyCrossing = (tracks: number): { w: World; trains: Vehicle[]; trucks: Vehicle[]; rows: number[] } => {
    const map = flatMap(40, 30);
    addIndustry(map, 'coal_mine', 2, 11);
    addIndustry(map, 'power_station', 36, 11);
    addIndustry(map, 'farm', 16, 19);
    addIndustry(map, 'food_factory', 16, 3);
    const w = new World(map);
    w.finance.money = 1e7;
    const rows = Array.from({ length: tracks }, (_, k) => 14 + k);
    for (const y of rows) {
      expect(w.buildRail(row(map, y, 2, 37)).ok).toBe(true);
      expect(w.placeStation(row(map, y, 2, 5)).ok).toBe(true);
      expect(w.placeStation(row(map, y, 34, 37)).ok).toBe(true);
    }
    expect(w.buildRoad(col(map, 14, 4, 19)).ok).toBe(true);
    for (const y of [5, 18]) expect(w.placeStop(y * 40 + 14, 'truck').ok).toBe(true);
    expect(w.placeDepot(8 * 40 + 15, 'road').ok).toBe(true);
    const stops = [...w.stops.values()].filter((s) => s.kinds[0] === 'truck').map((s) => s.id);
    const road = [...w.depots.keys()][0]!;
    const trucks = Array.from({ length: 8 }, () => w.buyVehicle(road, 'truck', 'grain')!);
    for (const t of trucks) expect(w.setRoute(t.id, [{ stopId: stops[1]!, fullLoad: true }, { stopId: stops[0]!, fullLoad: false }]).ok).toBe(true);
    const rail = [...w.stops.values()].filter((s) => s.kinds[0] === 'rail').map((s) => s.id);
    const trains = rows.map((_, k) => {
      expect(w.placeDepot((k ? 14 + tracks : 13) * 40 + 9, 'rail').ok).toBe(true);
      const t = w.buyTrain([...w.depots.keys()].at(-1)!, 'coal', 5)!;
      expect(w.setRoute(t.id, rail).ok).toBe(true);
      return t;
    });
    return { w, trains, trucks, rows };
  };

  it('are never held up for long at a crossing by trucks that queue behind it', () => {
    for (const tracks of [1, 2]) {
      const { w, trains, trucks, rows } = busyCrossing(tracks);
      const still = new Map<number, { at: string; ticks: number }>();
      let longest = 0;
      for (let k = 0; k < 1100 * TICKS_PER_DAY; k++) {
        w.step();
        for (const t of trains) {
          const at = `${t.tile}:${t.progress}`;
          const s = still.get(t.id);
          if (t.state === 'driving' && t.brokenTicks === 0 && s?.at === at) longest = Math.max(longest, ++s.ticks);
          else still.set(t.id, { at, ticks: 0 });
          // No truck on the tile while the train is on it.
          for (const y of rows) {
            const c = y * 40 + 14;
            if (t.tile === c || t.trail.includes(c)) expect(trucks.some((v) => v.state === 'driving' && v.tile === c)).toBe(false);
          }
        }
      }
      // A truck that breaks down on the track takes up to four days.
      expect(longest).toBeLessThanOrEqual(5 * TICKS_PER_DAY);
      expect(Math.min(...trucks.map((t) => t.arrivals))).toBeGreaterThan(5);
    }
  });

  it('turn around at a terminus', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', 3)!;
    w.setRoute(t.id, [mine, plant]);
    const visits: number[] = [];
    let last = 0;
    for (let k = 0; k < 200 * TICKS_PER_DAY; k++) {
      w.step();
      if (t.arrivals !== last) {
        last = t.arrivals;
        visits.push(t.lastStopId);
      }
    }
    expect(visits.length).toBeGreaterThanOrEqual(6);
    visits.forEach((s, k) => expect(s).toBe(k % 2 === 0 ? mine : plant));
  });
});

describe('bot railway', () => {
  for (const seed of ['rail-1', 'rail-2', 'rail-3']) {
    it(`runs a coal train at an operating profit (${seed})`, async () => {
      const w = new World(generateMap(seed, { size: 'medium', towns: 'normal' }));
      const line = buildCoalRailway(w, 4);
      expect(line, 'the bot found a place for a railway').not.toBe(null);
      for (let d = 0; d < 365 * 2; d++) {
        if (d % 30 === 0) await new Promise((r) => setTimeout(r, 0));
        for (let k = 0; k < TICKS_PER_DAY; k++) w.step();
      }
      const train = w.vehicles.find((v) => v.model === 'train')!;
      expect(w.delivered.coal ?? 0).toBeGreaterThan(0);
      expect(train.profitLastYear).toBeGreaterThan(0);
    });
  }
});

describe('performance', () => {
  it('simulates 180 road vehicles and 20 trains quickly', () => {
    const map = flatMap(64, 32);
    addIndustry(map, 'coal_mine', 2, 2);
    addIndustry(map, 'power_station', 56, 2);
    const w = new World(map);
    w.finance.money = 1e8;
    const M = 64;
    // Road with stops at both ends and a row of depots.
    w.buildRoad(row(map, 20, 1, 62));
    w.placeStop(20 * M + 2, 'bus');
    w.placeStop(20 * M + 61, 'bus');
    for (let x = 4; x < 60 && w.depots.size < 23; x += 2) w.placeDepot(21 * M + x, 'road');
    const busStops = [...w.stops.keys()];
    for (const d of [...w.depots.keys()]) {
      for (let k = 0; k < 8 && w.vehicles.length < 180; k++) w.setRoute(w.buyVehicle(d, 'bus')!.id, busStops);
    }
    // Two-track railway with big stations at both ends.
    w.buildRail(row(map, 6, 1, 62));
    w.buildRail(row(map, 7, 1, 62));
    w.placeStation(row(map, 6, 2, 7));
    w.placeStation(row(map, 7, 2, 7));
    w.placeStation(row(map, 6, 55, 60));
    w.placeStation(row(map, 7, 55, 60));
    for (const x of [20, 30, 40]) w.placeDepot(5 * M + x, 'rail');
    const railDepots = [...w.depots.values()].filter((d) => d.kind === 'rail').map((d) => d.id);
    const stations = [...w.stops.values()].filter((s) => s.kinds[0] === 'rail').map((s) => s.id);
    for (let k = 0; k < 20; k++) {
      const t = w.buyTrain(railDepots[k % 3]!, 'coal', 3)!;
      w.setRoute(t.id, stations);
    }
    expect(w.vehicles.length).toBe(200);
    const start = performance.now();
    for (let t = 0; t < 30 * TICKS_PER_DAY; t++) w.step();
    expect(performance.now() - start).toBeLessThan(3000);
    expect(w.vehicles.filter((v) => v.model === 'train' && v.arrivals > 0).length).toBeGreaterThan(0);
  });
});

/** A line with terminus stations on its very last tiles, built by dragging past the end. */
function terminusLine(): World {
  const map = flatMap(W, 16);
  addIndustry(map, 'coal_mine', 2, 2);
  addIndustry(map, 'power_station', 20, 2);
  const w = new World(map);
  w.finance.money = 1e7;
  w.buildRail(row(map, 6, 4, 21));
  expect(w.placeStation(row(map, 6, 1, 4)).ok).toBe(true);
  expect(w.placeStation(row(map, 6, 21, 24)).ok).toBe(true);
  expect(w.placeDepot(5 * W + 12, 'rail').ok).toBe(true);
  w.buildRail([5 * W + 12, 6 * W + 12]);
  return w;
}

describe('terminus stations', () => {
  it('are served by a train going back and forth', () => {
    const w = terminusLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', 5)!;
    expect(w.setRoute(t.id, [{ stopId: mine, fullLoad: true }, plant]).ok).toBe(true);
    runDays(w, 200);
    expect(t.arrivals).toBeGreaterThanOrEqual(4);
    expect(w.delivered.coal ?? 0).toBeGreaterThan(100);
  });
});

describe('changing wagons', () => {
  it('happens in the depot while the train keeps its route', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', 2)!;
    w.setRoute(t.id, [mine, plant]);
    runDays(w, 10);
    const price = t.price;
    expect(w.changeWagons(t.id, 5).ok).toBe(true);
    expect(t.wagons).toBe(2); // not yet: it must reach the depot first
    let days = 0;
    while (t.wagons === 2 && days < 120) {
      runDays(w, 1);
      days++;
    }
    expect(t.wagons).toBe(5);
    expect(t.pendingWagons).toBe(5);
    expect(t.capacity).toBe(150);
    expect(t.price).toBe(price + 3 * 5000);
    // Back on its route afterwards.
    const arrivals = t.arrivals;
    runDays(w, 80);
    expect(t.arrivals).toBeGreaterThan(arrivals);
    expect(t.orders.length).toBe(2);
  });

  it('removes wagons for 75 % of their price and keeps the load within capacity', () => {
    const w = coalLine();
    const t = w.buyTrain(0, 'coal', 4)!;
    const money = w.finance.money;
    expect(w.changeWagons(t.id, 1).ok).toBe(true); // idle in the depot: at once
    expect(t.wagons).toBe(1);
    expect(t.capacity).toBe(30);
    expect(w.finance.money - money).toBe(3 * 5000 * 0.75);
  });

  it('swaps the wagon type at the depot: new ones in full, old ones at 75 %, and drives on', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', 2)!;
    w.setRoute(t.id, [mine, plant]);
    runDays(w, 10);
    expect(w.changeWagons(t.id, 3, 'oil').ok).toBe(true);
    expect(t.cargo).toBe('coal'); // not yet
    expect(t.pendingCargo).toBe('oil');
    // The wish survives saving.
    expect(loadGame(saveGame(w)).vehicles[0]!.pendingCargo).toBe('oil');
    const [coal, oil] = [WAGONS[wagonTypeFor('coal')], WAGONS[wagonTypeFor('oil')]];
    expect(wagonChangeCost(t, 3, 'oil')).toBe(3 * oil.price - Math.round(2 * coal.price * 0.75));
    const price = t.price;
    for (let d = 0; t.cargo === 'coal' && d < 120; d++) runDays(w, 1);
    expect([t.cargo, t.wagons, t.pendingWagons, t.pendingCargo]).toEqual(['oil', 3, 3, undefined]);
    expect(t.capacity).toBe(trainCapacity('oil', 3));
    expect(t.load).toBe(0);
    expect(t.price).toBe(price + 3 * oil.price - 2 * coal.price);
    expect(t.orders.length).toBe(2);
    // Its line has nothing for tank wagons, and says so; coal fits.
    expect(routeCarries(w, t.orders, 'oil')).toBe(false);
    expect(routeCarries(w, t.orders, 'coal')).toBe(true);
    // Back to coal: it earns again.
    expect(w.changeWagons(t.id, 3, 'coal').ok).toBe(true);
    for (let d = 0; t.cargo === 'oil' && d < 120; d++) runDays(w, 1);
    expect(t.cargo).toBe('coal');
    const delivered = t.arrivals;
    runDays(w, 80);
    expect(t.arrivals).toBeGreaterThan(delivered);
  });

  it('a new cargo for the same wagons costs nothing, and a wish can be taken back', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', 2)!;
    const same = WAGONS[wagonTypeFor('coal')].cargo.find((c) => c !== 'coal')!;
    expect(wagonChangeCost(t, 2, same)).toBe(0);
    const money = w.finance.money;
    expect(w.changeWagons(t.id, 2, same).ok).toBe(true); // in the depot: at once
    expect(t.cargo).toBe(same);
    expect(w.finance.money).toBe(money);
    w.changeWagons(t.id, 2, 'coal');
    w.setRoute(t.id, [mine, plant]);
    runDays(w, 5);
    w.changeWagons(t.id, 2, 'oil');
    expect(w.changeWagons(t.id, 2, 'coal').ok).toBe(true);
    expect(t.pendingCargo).toBeUndefined();
  });

  it('refuses a length the platforms cannot take, and can be cancelled', () => {
    const w = coalLine();
    const [mine, plant] = stationIds(w);
    const t = w.buyTrain(0, 'coal', 2)!;
    w.setRoute(t.id, [mine, plant]);
    expect(w.changeWagons(t.id, MAX_WAGONS).ok).toBe(false); // platforms are 4 tiles
    expect(w.changeWagons(t.id, 7).ok).toBe(true);
    expect(t.pendingWagons).toBe(7);
    expect(w.changeWagons(t.id, 2).ok).toBe(true);
    expect(t.pendingWagons).toBe(2);
    expect(w.changeWagons(t.id, 0).ok).toBe(false);
  });
});
