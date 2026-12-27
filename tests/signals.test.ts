import { describe, expect, it } from 'vitest';
import { isGreen, signalsOf } from '../src/render/signals.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { SIGNAL_PRICE, roomAt } from '../src/sim/signals.ts';
import { inDepot } from '../src/sim/trains.ts';
import type { Vehicle } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { col, flatMap, row } from './helpers.ts';

const W = 72;
const at = (x: number, y: number): number => y * W + x;
const [N, E, S, WEST] = [1, 2, 4, 8];

function open(): World {
  const w = new World(flatMap(W, 44));
  w.finance.money = 1e9;
  return w;
}
const ok = (r: { ok: boolean; reason?: string }): void => expect(r).toMatchObject({ ok: true });

/** Places a signal and turns it until it is for trains going `ways`. */
function signal(w: World, i: number, ways: number): void {
  for (let k = 0; k < 4 && w.signals[i] !== ways; k++) ok(w.placeSignal(i));
  expect(w.signals[i]).toBe(ways);
}

function train(w: World, depot: number, route: number[], wagons = 3): Vehicle {
  const t = w.buyTrain([...w.depots.keys()][depot]!, 'coal', wagons)!;
  ok(w.setRoute(t.id, route));
  return t;
}

/** Runs the game; no two trains may ever be on the same tile. Returns the arrivals. */
function run(w: World, days: number, each: () => void = () => {}): number {
  const before = w.vehicles.reduce((n, v) => n + v.arrivals, 0);
  for (let k = 0; k < days * TICKS_PER_DAY; k++) {
    w.step();
    each();
    if (k % 5 !== 0) continue;
    const tiles = w.vehicles.filter((t) => !inDepot(w, t)).flatMap((t) => [t.tile, ...t.trail]);
    expect(new Set(tiles).size).toBe(tiles.length);
  }
  return w.vehicles.reduce((n, v) => n + v.arrivals, 0) - before;
}

/** Two lines that cross in (31, 20), each with a station at both ends and a depot. */
function crossing(): World {
  const w = open();
  ok(w.buildRail(row(w.map, 20, 2, 60)));
  ok(w.buildRail(col(w.map, 31, 2, 40)));
  for (const x of [3, 57]) ok(w.placeStation(row(w.map, 20, x, x + 2)));
  for (const y of [3, 37]) ok(w.placeStation(col(w.map, 31, y, y + 2)));
  ok(w.placeDepot(at(8, 19), 'rail'));
  ok(w.placeDepot(at(32, 8), 'rail'));
  return w;
}

/** A double track with two platforms and a crossover at each end. */
function double(signals: boolean): World {
  const w = open();
  for (const y of [10, 11]) ok(w.buildRail(row(w.map, y, 2, 65)));
  for (const x of [8, 9, 58, 59]) ok(w.buildRail([at(x, 10), at(x, 11)]));
  for (const x of [3, 62]) for (const y of [10, 11]) ok(w.placeStation(row(w.map, y, x, x + 2)));
  ok(w.placeDepot(at(7, 9), 'rail'));
  if (signals) {
    for (let x = 14; x < 56; x += 7) {
      signal(w, at(x, 10), E);
      signal(w, at(x, 11), WEST);
    }
  }
  return w;
}

describe('placing signals', () => {
  it('starts with trains going to the nearest switch, then turns for free: the other way, both ways and round again', () => {
    const w = crossing();
    const money = w.money;
    const seen: number[] = [];
    for (let k = 0; k < 4; k++) {
      expect(w.placeSignal(at(29, 20))).toMatchObject({ ok: true, cost: k === 0 ? SIGNAL_PRICE : 0 });
      seen.push(w.signals[at(29, 20)]!);
    }
    expect(seen).toEqual([E, WEST, E | WEST, E]);
    expect(money - w.money).toBe(1500);
    ok(w.placeSignal(at(33, 20)));
    expect(w.signals[at(33, 20)]).toBe(WEST);
    ok(w.placeSignal(at(31, 23)));
    expect(w.signals[at(31, 23)]).toBe(N);
    expect(w.infrastructureValue() - crossing().infrastructureValue()).toBe(3 * SIGNAL_PRICE);
  });

  it('is refused where no train could wait', () => {
    const w = crossing();
    w.buildRoad(col(w.map, 40, 17, 23));
    w.buildRail([at(45, 25), at(46, 25), at(46, 26), at(47, 26)]);
    const reasons = [at(10, 30), at(31, 20), at(4, 20), at(40, 20), at(46, 25), at(8, 19)].map((i) => w.placeSignal(i).reason);
    expect(reasons.every((r) => r !== undefined)).toBe(true);
    expect(new Set(reasons).size).toBeGreaterThan(4);
    expect(w.signals.every((s) => s === 0)).toBe(true);
    w.finance.money = 1000;
    w.finance.loan = 1e9;
    expect(w.placeSignal(at(29, 20)).ok).toBe(false);
  });

  it('is undone, removed with one tap, and goes with its track', () => {
    const w = crossing();
    const i = at(29, 20);
    signal(w, i, E);
    const money = w.money;
    expect(w.undo()).toBe(true);
    expect([w.signals[i], w.money - money]).toEqual([0, 1500]);
    signal(w, i, E);
    ok(w.demolish([i]));
    expect([w.signals[i], w.rails[i]]).toEqual([0, 10]);
    signal(w, i, E);
    ok(w.demolish([i, i - 1]));
    expect([w.signals[i], w.rails[i]]).toEqual([0, 0]);
    // Without its neighbour the track is no longer whole here, so the signal goes too.
    signal(w, at(35, 20), E);
    ok(w.demolish([at(36, 20)]));
    expect(w.signals[at(35, 20)]).toBe(0);
  });

  it('keeps switches, roads, platforms and depots off its tile', () => {
    const w = crossing();
    signal(w, at(24, 20), E);
    expect(w.buildRail(col(w.map, 24, 20, 24)).reason).toMatch(/signal/);
    expect(w.buildRail(col(w.map, 24, 17, 23)).reason).toMatch(/signal/);
    expect(w.buildRoad(col(w.map, 24, 17, 23)).reason).toMatch(/signal/);
    expect(w.placeStation(row(w.map, 20, 23, 25)).reason).toMatch(/signal/);
    expect(w.placeDepot(at(24, 21), 'rail').reason).toMatch(/signal/);
    expect(w.rails[at(24, 20)]).toBe(10);
  });

  it('tells how long a train can be that waits there', () => {
    const w = crossing();
    expect(roomAt(w, at(29, 20), E)).toBe(11);
    // From the platform on (5, 20) and the depot switch on (8, 20): only 10 and 9 are free.
    expect(roomAt(w, at(10, 20), E)).toBe(3);
    expect(roomAt(w, at(32, 20), E)).toBe(1);
  });
});

describe('trains and signals', () => {
  it('wait in front of a crossing instead of far away, clear of everything behind them', () => {
    const arrivals = [false, true].map((signals) => {
      const w = crossing();
      if (signals) {
        signal(w, at(29, 20), E);
        signal(w, at(33, 20), WEST);
        signal(w, at(31, 18), S);
        signal(w, at(31, 22), N);
      }
      const [a, b, c, d] = [...w.stops.keys()];
      train(w, 0, [b!, a!]);
      train(w, 1, [d!, c!]);
      let waited = 0;
      const n = run(w, 500, () => {
        for (const t of w.vehicles) {
          if (!signals || t.state !== 'lost' || !t.holding) continue;
          waited++;
          expect(w.signals[t.tile]).not.toBe(0);
          expect([t.tile, ...t.trail]).not.toContain(at(31, 20));
        }
      });
      if (signals) expect(waited).toBeGreaterThan(0);
      return n;
    });
    expect(arrivals[1]).toBeGreaterThan(arrivals[0]! * 1.1);
  });

  it('follow each other on a double track, each way on its own track', () => {
    const arrivals = [false, true].map((signals) => {
      const w = double(signals);
      const [a, b] = [...w.stops.keys()];
      for (let k = 0; k < 5; k++) {
        train(w, 0, [b!, a!]);
        run(w, 12);
      }
      const wrong = (t: Vehicle): boolean => t.trail.length > 0 && w.signals[t.tile] !== 0 && (w.signals[t.tile]! & w.dirBetween(t.trail[0]!, t.tile)) === 0;
      return run(w, 500, () => {
        if (signals) expect(w.vehicles.some(wrong)).toBe(false);
      });
    });
    expect(arrivals[1]).toBeGreaterThan(arrivals[0]! * 1.8);
  });

  it('are ignored by a train that is too long to wait there', () => {
    const w = crossing();
    signal(w, at(10, 20), E); // room for 3 wagons
    const [a, b] = [...w.stops.keys()];
    const t = train(w, 0, [b!, a!], 5);
    let seen = false;
    run(w, 60, () => (seen ||= t.state === 'lost' && t.holding === true));
    expect(seen).toBe(false);
    expect(t.arrivals).toBeGreaterThan(1);
  });

  it('keep going on single track with passing tracks, however badly the signals are placed', () => {
    for (const every of [3, 5, 8]) {
      const w = open();
      ok(w.buildRail(row(w.map, 10, 1, 65)));
      for (const x of [2, 32, 61]) ok(w.placeStation(row(w.map, 10, x, x + 2)));
      ok(w.placeDepot(at(6, 9), 'rail'));
      ok(w.buildSiding(row(w.map, 10, 12, 21)));
      ok(w.buildSiding(row(w.map, 10, 43, 52)));
      for (let i = every; i < w.size; i += every) if (w.placeSignal(i).ok) for (let k = i % 3; k > 0; k--) w.placeSignal(i);
      const [a, b, c] = [...w.stops.keys()];
      for (const route of [[a!, c!], [c!, a!], [a!, b!, c!, b!]]) {
        train(w, 0, route, 2);
        run(w, 15);
      }
      for (let half = 0; half < 4; half++) {
        const before = w.vehicles.map((t) => t.arrivals);
        run(w, 182);
        w.vehicles.forEach((t, k) => expect(t.arrivals).toBeGreaterThan(before[k]!));
      }
    }
  });

  it('go on in the same way after saving, and old saves have no signals', () => {
    const w = double(true);
    const [a, b] = [...w.stops.keys()];
    for (let k = 0; k < 4; k++) {
      train(w, 0, [b!, a!]);
      run(w, 10);
    }
    const file = JSON.parse(JSON.stringify(saveGame(w)));
    const copy = loadGame(file);
    for (let k = 0; k < 3000; k++) {
      w.step();
      copy.step();
    }
    expect(copy.vehicles.map((v) => [v.tile, v.arrivals])).toEqual(w.vehicles.map((v) => [v.tile, v.arrivals]));
    delete file.world.signals;
    expect(loadGame(file).signals.every((s) => s === 0)).toBe(true);
  });
});

describe('the lamps', () => {
  it('are red for a train that waits and green for one that goes by', () => {
    const w = crossing();
    signal(w, at(29, 20), E);
    signal(w, at(31, 18), S);
    const lights = signalsOf(w);
    expect(lights.map((s) => s.placed)).toEqual([S, E]);
    expect(lights.every((s) => isGreen(w, s))).toBe(true);
    const [a, b, c, d] = [...w.stops.keys()];
    train(w, 0, [b!, a!]);
    train(w, 1, [d!, c!]);
    let [red, green] = [0, 0];
    run(w, 400, () => {
      for (const s of lights) {
        const t = w.vehicles.find((v) => v.tile === s.tile && v.trail.length > 0 && w.dirBetween(v.trail[0]!, v.tile) === s.placed);
        if (!t) continue;
        if (t.state === 'lost') {
          expect(isGreen(w, s)).toBe(false);
          red++;
        } else if (t.state === 'driving' && t.path[t.pathIndex + 1] !== undefined) {
          expect(isGreen(w, s)).toBe(true);
          green++;
        }
      }
      expect(lights.filter((s) => w.railReserved[at(31, 20)]! >= 0 && isGreen(w, s)).length).toBeLessThan(2);
    });
    expect(red).toBeGreaterThan(0);
    expect(green).toBeGreaterThan(0);
  });

  it('take the place of the automatic signal on a passing track', () => {
    const w = open();
    ok(w.buildRail(row(w.map, 14, 2, 36)));
    ok(w.buildSiding([...row(w.map, 14, 14, 23), at(23, 15)]));
    expect(signalsOf(w)).toHaveLength(4);
    signal(w, at(22, 14), E);
    const all = signalsOf(w);
    expect(all).toHaveLength(4);
    expect(all.filter((s) => s.placed !== undefined)).toHaveLength(1);
  });
});
