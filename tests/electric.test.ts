import { describe, expect, it } from 'vitest';
import { WaterKind } from '../src/mapgen/types.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { WIRE_PRICE, joinedTrack, lacksWires, routeWired } from '../src/sim/electric.ts';
import { loadGame, saveGameToString } from '../src/sim/save.ts';
import { LOCOS } from '../src/sim/trains.ts';
import type { LocoId, Vehicle } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { addIndustry, flatMap, row, setWater } from './helpers.ts';

const W = 60;
const Y = 10;
const runDays = (w: World, days: number): void => {
  for (let t = 0; t < days * TICKS_PER_DAY; t++) w.step();
};

/** A coal line of 40 tiles with a depot halfway. */
function line(): World {
  const map = flatMap(W, 24);
  addIndustry(map, 'coal_mine', 5, 6);
  addIndustry(map, 'power_station', 50, 6);
  const w = new World(map);
  w.finance.money = 1e7;
  expect(w.buildRail(row(map, Y, 5, 52)).ok).toBe(true);
  expect(w.placeStation(row(map, Y, 6, 8)).ok && w.placeStation(row(map, Y, 49, 51)).ok).toBe(true);
  expect(w.placeDepot((Y + 1) * W + 25, 'rail').ok).toBe(true);
  return w;
}
function train(w: World, loco: LocoId): Vehicle {
  // Before the clock moves, so nothing on the map changes: any locomotive can be had.
  w.isAvailable = () => true;
  const v = w.buyTrain(0, 'coal', 3, loco)!;
  expect(w.setRoute(v.id, [...w.stops.keys()]).ok).toBe(true);
  return v;
}

describe('wires', () => {
  it('go over all joined track with a tap, and over a part with a drag', () => {
    const w = line();
    const part = w.planWires(row(w.map, Y, 12, 19));
    expect(part).toMatchObject({ ok: true, cost: 8 * WIRE_PRICE });
    const all = w.planWires([Y * W + 30]);
    expect(all.tiles.length).toBe(48);
    // A finger that misses the track by one tile means it all the same.
    expect(w.planWires([(Y - 1) * W + 30]).tiles.length).toBe(48);
    expect(w.planWires([3 * W + 30]).ok).toBe(false);
    const money = w.money;
    expect(w.buildWires([Y * W + 30]).ok).toBe(true);
    expect(money - w.money).toBe(48 * WIRE_PRICE);
    expect(w.planWires([Y * W + 30])).toMatchObject({ ok: false, reason: expect.stringContaining('already') });
    expect(w.undo()).toBe(true);
    expect(w.money).toBe(money);
    expect(w.wires.includes(1)).toBe(false);
  });

  it('cost upkeep, and go with the track', () => {
    const w = line();
    const before = w.infrastructureValue();
    w.buildWires([Y * W + 30]);
    expect(w.infrastructureValue() - before).toBe(48 * WIRE_PRICE);
    expect(w.demolish([Y * W + 40]).ok).toBe(true);
    expect(w.wires[Y * W + 40]).toBe(0);
    w.buildRail(row(w.map, Y, 39, 41));
    expect(w.wires[Y * W + 40]).toBe(0);
    expect(w.planWires([Y * W + 30]).tiles).toEqual([Y * W + 40]);
  });

  it('reach through tunnels, over bridges and along passing tracks', () => {
    const map = flatMap(W, 24);
    for (let x = 20; x < 26; x++) for (let y = 0; y < 24; y++) map.heights[y * W + x] = 3;
    for (let y = 0; y < 24; y++) setWater(map, 40, y, WaterKind.River);
    const w = new World(map);
    w.finance.money = 1e7;
    w.buildRail(row(map, Y, 5, 19));
    expect(w.buildTunnel('rail', Y * W + 19, Y * W + 26).ok).toBe(true);
    expect(w.buildRail(row(map, Y, 26, 50)).ok).toBe(true);
    expect(w.buildSiding(row(map, Y, 8, 16)).ok).toBe(true);
    // Another track over the first one.
    const up = Array.from({ length: 15 }, (_, k) => (Y - 7 + k) * W + 33);
    expect(w.buildFlyover(up).ok).toBe(true);
    const all = joinedTrack(w, Y * W + 6);
    expect(all.some((t) => t >= w.size)).toBe(true);
    expect(all).toContain((Y + 1) * W + 10);
    expect(all).not.toContain(3 * W + 33);
    expect(w.buildWires([Y * W + 6]).ok).toBe(true);
    expect(all.every((t) => w.wires[t] === 1)).toBe(true);
  });

  it('go up with a track that is lifted onto a bridge', () => {
    const w = line();
    w.buildRail(Array.from({ length: 21 }, (_, k) => (k + 1) * W + 35));
    w.buildWires([Y * W + 20]);
    expect(w.buildFlyover(Array.from({ length: 9 }, (_, k) => (Y - 4 + k) * W + 35)).ok).toBe(true);
    const deck = Y * W + 35;
    expect(w.rails[deck + w.size]).not.toBe(0);
    expect(w.wires[deck + w.size]).toBe(1);
    expect(w.wires[deck]).toBe(1);
  });
});

describe('electric trains', () => {
  it('stand still without wires, and set off by themselves when they come', () => {
    const w = line();
    const v = train(w, 'heron');
    expect(routeWired(w, v)).toBe(false);
    runDays(w, 60);
    expect(v.arrivals).toBe(0);
    expect(lacksWires(w, v)).toBe(true);
    expect(w.news.some((n) => n.text.includes('no wires'))).toBe(true);
    expect(w.buildWires([Y * W + 30]).ok).toBe(true);
    expect(lacksWires(w, v)).toBe(false);
    runDays(w, 60);
    expect(v.arrivals).toBeGreaterThan(1);
  });

  it('never leave the wires, also when there is a shorter way', () => {
    const w = line();
    // A way round that is wired, while the straight track is not.
    const round = [Y * W + 30, ...row(w.map, Y - 3, 30, 40).map((t) => t), Y * W + 40];
    const path = [Y * W + 30, (Y - 1) * W + 30, (Y - 2) * W + 30, ...round.slice(1, -1), (Y - 2) * W + 40, (Y - 1) * W + 40, Y * W + 40];
    expect(w.buildRail(path).ok).toBe(true);
    expect(w.buildWires([...row(w.map, Y, 5, 30)]).ok).toBe(true);
    expect(w.buildWires([...row(w.map, Y, 40, 52)]).ok).toBe(true);
    expect(w.buildWires(path).ok).toBe(true);
    const v = train(w, 'heron');
    expect(routeWired(w, v)).toBe(true);
    for (let t = 0; t < 120 * TICKS_PER_DAY; t++) {
      w.step();
      expect(w.wires[v.tile] === 1 || w.depotAt[v.tile]! >= 0).toBe(true);
    }
    expect(v.arrivals).toBeGreaterThan(2);
  });

  it('share the line with steam trains', () => {
    const w = line();
    w.buildSiding(row(w.map, Y, 28, 38));
    w.buildWires([Y * W + 30]);
    const all = [train(w, 'heron'), train(w, 'kestrel'), train(w, 'heron')];
    runDays(w, 400);
    for (const v of all) expect(v.arrivals).toBeGreaterThan(8);
  });

  it('cannot replace a steam engine before the wires are up', () => {
    const w = line();
    const v = train(w, 'kestrel');
    while (w.year < 1940) w.tick += 360 * TICKS_PER_DAY;
    expect(w.replaceVehicle(v.id, 'heron')).toMatchObject({ ok: false, reason: expect.stringContaining('wires') });
    w.buildWires([Y * W + 30]);
    expect(w.replaceVehicle(v.id, 'heron').ok).toBe(true);
  });

  it('come in 1940 and are cheaper to run, but need the wires to pay for', () => {
    expect(LOCOS.heron.fromYear).toBe(1940);
    expect(LOCOS.heron.runningCost).toBeLessThan(LOCOS.kestrel.runningCost);
    expect(LOCOS.heron.speedKmh).toBeGreaterThan(LOCOS.kestrel.speedKmh);
    expect(LOCOS.falcon.electric).toBeUndefined();
    expect(LOCOS.swift.electric).toBe(true);
  });

  it('get wires for free in games from before there were any', () => {
    const w = line();
    const v = train(w, 'swift');
    const file = JSON.parse(saveGameToString(w));
    file.version = 7;
    delete file.world.wires;
    const old = loadGame(file);
    expect(old.wires[Y * W + 30]).toBe(1);
    runDays(old, 60);
    expect(old.vehicles.find((x) => x.id === v.id)!.arrivals).toBeGreaterThan(1);
    // Steam lines stay as they were.
    const steam = line();
    train(steam, 'kestrel');
    const file2 = JSON.parse(saveGameToString(steam));
    file2.version = 7;
    delete file2.world.wires;
    expect(loadGame(file2).wires.includes(1)).toBe(false);
  });
});
