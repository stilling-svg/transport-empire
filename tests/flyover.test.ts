import { describe, expect, it } from 'vitest';
import { Occupant } from '../src/mapgen/types.ts';
import { carPlace } from '../src/render/vehiclePath.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { deckOf } from '../src/sim/flyover.ts';
import { findPathToAny } from '../src/sim/pathfinding.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { inDepot } from '../src/sim/trains.ts';
import { World } from '../src/sim/world.ts';
import { col, flatMap, row } from './helpers.ts';

const W = 72;
const at = (x: number, y: number): number => y * W + x;
const ok = (r: { ok: boolean; reason?: string }): void => expect(r).toMatchObject({ ok: true });

function open(): World {
  const w = new World(flatMap(W, 44));
  w.finance.money = 1e9;
  return w;
}
/** A line along column 31, to be crossed on row 20. */
function below(): World {
  const w = open();
  ok(w.buildRail(col(w.map, 31, 2, 40)));
  return w;
}
const way = (w: World, a: number, b: number): number[] | null => findPathToAny(w.rails, W, 44, a, new Set([b]));
/** Everything about the track, for comparing before and after. */
const state = (w: World): string => [w.rails, w.roads, w.level, w.tunnelHeight].map((a) => a.join('')).join('|');

describe('building railway bridges', () => {
  it('adds ramps on both sides, three steps up, for the agreed price', () => {
    const w = below();
    const plan = w.planFlyover(row(w.map, 20, 30, 32));
    expect(plan).toMatchObject({ ok: true, deck: [at(31, 20)], height: 4, cost: 2000 + 4 * 200 + 6 * 150 });
    const money = w.money;
    expect(w.buildFlyover(row(w.map, 20, 30, 32))).toMatchObject({ ok: true, cost: 3700 });
    expect(money - w.money).toBe(3700);
    expect([29, 30, 32, 33].map((x) => w.level[at(x, 20)])).toEqual([2, 3, 3, 2]);
    expect([w.level[at(31, 20)], w.rails[at(31, 20)], w.tunnelHeight[at(31, 20)]]).toEqual([1, 5, 4]);
    // The two lines do not meet.
    expect(way(w, at(29, 20), at(33, 20))).toEqual([at(29, 20), at(30, 20), at(31, 20) + w.size, at(32, 20), at(33, 20)]);
    expect(way(w, at(31, 2), at(31, 40))).toHaveLength(39);
    expect(way(w, at(29, 20), at(31, 40))).toBeNull();
  });

  it('works from all directions and joins track that is in line', () => {
    for (const back of [false, true]) {
      const w = open();
      ok(w.buildRail(row(w.map, 20, 2, 60)));
      ok(w.buildRail(col(w.map, 31, 2, 17)));
      ok(w.buildRail(col(w.map, 31, 23, 40)));
      const drag = col(w.map, 31, 19, 21);
      ok(w.buildFlyover(back ? drag.reverse() : drag));
      expect(way(w, at(31, 2), at(31, 40))).toHaveLength(39);
      expect(way(w, at(2, 20), at(31, 40))).toBeNull();
    }
  });

  it('lays track along the whole drag, and goes over double track and roads', () => {
    const w = below();
    ok(w.buildRail(col(w.map, 32, 2, 40)));
    ok(w.buildRoad(col(w.map, 34, 2, 40)));
    ok(w.buildFlyover(row(w.map, 20, 20, 45)));
    expect(row(w.map, 20, 20, 45).filter((i) => deckOf(w, i))).toEqual(row(w.map, 20, 31, 34));
    expect(way(w, at(20, 20), at(45, 20))).toHaveLength(26);
    expect(w.roads[at(34, 20)]).toBe(5);
    // A road that is only in the way of the ramp is bridged as well.
    ok(w.buildRoad(col(w.map, 36, 24, 40)));
    ok(w.buildFlyover(row(w.map, 30, 30, 35)));
    expect(deckOf(w, at(36, 30))).toBe(10);
  });

  it('lifts one line of an old crossing, also over a road', () => {
    const w = below();
    ok(w.buildRail(row(w.map, 20, 10, 50)));
    ok(w.buildRoad(col(w.map, 40, 2, 40)));
    expect(w.rails[at(31, 20)]).toBe(15);
    ok(w.buildFlyover(row(w.map, 20, 30, 32)));
    expect(w.rails[at(31, 20)]).toBe(5);
    ok(w.buildFlyover(row(w.map, 20, 39, 41)));
    expect([w.rails[at(40, 20)], w.roads[at(40, 20)]]).toEqual([0, 5]);
    expect(way(w, at(10, 20), at(50, 20))).toHaveLength(41);
    expect(way(w, at(10, 20), at(31, 40))).toBeNull();
  });

  it('says what is wrong', () => {
    const w = below();
    const no = (drag: number[]): string => {
      const r = w.buildFlyover(drag);
      expect(r.ok).toBe(false);
      return r.reason!;
    };
    expect(no(row(w.map, 20, 10, 20))).toMatch(/Drag across/);
    expect(no([at(31, 20)])).toMatch(/Drag across/);
    ok(w.placeStation(col(w.map, 31, 10, 13)));
    expect(no(row(w.map, 11, 30, 32))).toMatch(/platform/);
    ok(w.placeSignal(at(31, 25)));
    expect(no(row(w.map, 25, 30, 32))).toMatch(/signal/);
    ok(w.buildRail(row(w.map, 30, 31, 35)));
    expect(no(row(w.map, 30, 30, 32))).toMatch(/switch/);
    ok(w.buildRail(row(w.map, 35, 31, 33)));
    w.map.occupant[at(29, 17)] = Occupant.Town;
    expect(no(row(w.map, 17, 30, 32))).toMatch(/Houses/);
    ok(w.buildFlyover(row(w.map, 20, 30, 32)));
    expect(no(row(w.map, 20, 30, 32))).toMatch(/bridge/);
    expect(no(col(w.map, 30, 19, 21))).not.toBe('');
    for (let y = 0; y < 44; y++) if (y % 2 === 0) w.map.heights[at(50, y)] = 9;
    w.buildRail(col(w.map, 52, 2, 40));
    expect(no(row(w.map, 4, 51, 53))).toMatch(/steep/);
  });

  it('keeps everything else off the bridge and from below it', () => {
    const w = below();
    ok(w.buildFlyover(row(w.map, 20, 30, 32)));
    const before = state(w);
    for (const r of [
      w.placeSignal(at(31, 20)),
      w.placeStation(col(w.map, 31, 19, 21)),
      w.placeStation(row(w.map, 20, 29, 30)),
      w.buildRail(row(w.map, 20, 31, 32)),
      w.buildRail(col(w.map, 30, 18, 22)),
      w.buildRail([at(30, 20), at(30, 21), at(30, 22)]),
      w.buildRoad(col(w.map, 30, 18, 22)),
      w.buildRail([at(31, 21), at(31, 20), at(32, 20)]),
      w.buildTunnel('rail', at(30, 20), at(35, 20)),
    ]) expect(r.ok).toBe(false);
    expect(state(w)).toBe(before);
    // Track along the line below is still fine.
    ok(w.placeStation(col(w.map, 31, 22, 25)));
  });

  it('is removed as a whole with its ramps, and undone', () => {
    const w = below();
    const plain = state(w);
    ok(w.buildFlyover(row(w.map, 20, 30, 32)));
    expect(w.undo()).toBe(true);
    expect(state(w)).toBe(plain);
    for (const tap of [at(31, 20), at(30, 20)]) {
      ok(w.buildFlyover(row(w.map, 20, 30, 32)));
      const built = state(w);
      ok(w.demolish([tap]));
      expect(state(w)).toBe(plain);
      expect(w.undo()).toBe(true);
      expect(state(w)).toBe(built);
      ok(w.demolish(row(w.map, 20, 28, 34)));
      expect(w.rails[at(31, 20)]).toBe(5);
      expect(state(w)).toBe(plain);
    }
  });

  it('leaves the ramp of the next bridge alone', () => {
    const w = below();
    ok(w.buildRail(col(w.map, 35, 2, 40)));
    ok(w.buildFlyover(row(w.map, 20, 30, 32)));
    ok(w.buildFlyover(row(w.map, 20, 33, 36)));
    const bridges = row(w.map, 20, 29, 37).filter((i) => deckOf(w, i));
    expect(bridges).toEqual([at(31, 20), at(35, 20)]);
    expect(way(w, at(29, 20), at(37, 20))).toHaveLength(9);
    ok(w.demolish([at(31, 20)]));
    expect(way(w, at(34, 20), at(37, 20))).toHaveLength(4);
    expect(deckOf(w, at(35, 20))).toBe(10);
  });

  it('follows hilly ground', () => {
    const w = below();
    for (let x = 0; x < W; x++) for (let y = 0; y < 44; y++) if (x < 30) w.map.heights[at(x, y)] = 3;
    w.level.set(w.map.heights);
    ok(w.buildFlyover(row(w.map, 20, 25, 36)));
    const line = way(w, at(25, 20), at(36, 20))!;
    for (let k = 1; k < line.length; k++) expect(Math.abs(w.heightOf(line[k]!) - w.heightOf(line[k - 1]!))).toBeLessThan(2);
  });
});

describe('trains on railway bridges', () => {
  /** Two lines across each other, with a train on each; returns the arrivals in 400 days. */
  function lines(bridge: boolean): World {
    const w = below();
    if (bridge) ok(w.buildFlyover(row(w.map, 20, 2, 60)));
    else ok(w.buildRail(row(w.map, 20, 2, 60)));
    for (const x of [3, 57]) ok(w.placeStation(row(w.map, 20, x, x + 2)));
    for (const y of [3, 37]) ok(w.placeStation(col(w.map, 31, y, y + 2)));
    ok(w.placeDepot(at(8, 19), 'rail'));
    ok(w.placeDepot(at(32, 8), 'rail'));
    const [a, b, c, d] = [...w.stops.keys()];
    const depots = [...w.depots.keys()];
    ok(w.setRoute(w.buyTrain(depots[0]!, 'coal', 5)!.id, [b!, a!]));
    ok(w.setRoute(w.buyTrain(depots[1]!, 'coal', 5)!.id, [d!, c!]));
    return w;
  }

  it('go over and under each other without waiting', () => {
    const [flat, high] = [lines(false), lines(true)];
    let both = 0;
    let waited = 0;
    for (let k = 0; k < 400 * TICKS_PER_DAY; k++) {
      flat.step();
      high.step();
      const on = high.vehicles.filter((t) => !inDepot(high, t)).flatMap((t) => [t.tile, ...t.trail]);
      expect(new Set(on).size).toBe(on.length);
      if (on.includes(at(31, 20)) && on.includes(at(31, 20) + high.size)) both++;
      waited += high.vehicles.filter((t) => t.state === 'lost').length;
    }
    expect(both).toBeGreaterThan(0);
    expect(waited).toBe(0);
    const sum = (w: World): number => w.vehicles.reduce((n, v) => n + v.arrivals, 0);
    expect(sum(high)).toBeGreaterThan(sum(flat));
  });

  it('climb evenly up the ramps and down again', () => {
    const w = lines(true);
    const track = { layer: w.rails, width: W, heights: w.level, tunnelHeight: w.tunnelHeight };
    const t = w.vehicles[0]!;
    let last: { x: number; h: number } | null = null;
    let top = 0;
    for (let k = 0; k < 60 * TICKS_PER_DAY; k++) {
      w.step();
      if (t.state !== 'driving' || inDepot(w, t)) {
        last = null;
        continue;
      }
      const p = carPlace(t, 0, track);
      if (last && Math.abs(p.x - last.x) < 0.4) expect(Math.abs(p.h - last.h)).toBeLessThan(0.45);
      top = Math.max(top, p.h);
      last = p;
    }
    expect(top).toBe(4);
  });

  it('keep the bridge while a train is on it, and go on after saving', () => {
    const w = lines(true);
    for (let k = 0; k < 9000 && !w.vehicles[0]!.trail.includes(at(31, 20) + w.size); k++) w.step();
    expect(w.demolish([at(31, 20)]).reason).toMatch(/train/);
    const copy = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
    for (let k = 0; k < 2000; k++) {
      w.step();
      copy.step();
    }
    expect(copy.vehicles.map((v) => [v.tile, v.arrivals])).toEqual(w.vehicles.map((v) => [v.tile, v.arrivals]));
  });

  it('do not stop the road traffic below', () => {
    const w = open();
    ok(w.buildRoad(col(w.map, 31, 2, 40)));
    ok(w.buildFlyover(row(w.map, 20, 2, 60)));
    expect(w.roads[at(31, 20)]).toBe(5);
    expect(w.rails[at(31, 20)]).toBe(0);
  });
});
