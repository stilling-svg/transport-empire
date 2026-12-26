import { describe, expect, it } from 'vitest';
import { WaterKind, type GameMap } from '../src/mapgen/types.ts';
import { World } from '../src/sim/world.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { arrowStep } from '../src/ui/arrowPlan.ts';
import { addTown, col, flatMap, row, setWater } from './helpers.ts';

const W = 24;
const at = (x: number, y = 5): number => y * W + x;
/** A map whose ground along y = 5 has these heights from x = 2 on (2 everywhere else on that line). */
function ground(heights: readonly number[], more: (map: GameMap) => void = () => {}): World {
  const map = flatMap(W, W);
  map.maxHeight = 9;
  map.heights.fill(2);
  heights.forEach((h, k) => (map.heights[at(2 + k)] = h));
  more(map);
  const w = new World(map);
  w.finance.money = 1e6;
  return w;
}
const levels = (w: World, n: number): number[] => Array.from({ length: n }, (_, k) => w.level[at(2 + k)]!);
const line = (w: World, n: number): number[] => row(w.map, 5, 2, 1 + n);

describe('hollows', () => {
  it('are filled for roads and track, at a price for every step', () => {
    for (const kind of ['road', 'rail'] as const) {
      const w = ground([2, 1, 2, 2]);
      const money = w.finance.money;
      const r = kind === 'road' ? w.buildRoad(line(w, 4)) : w.buildRail(line(w, 4));
      expect(r).toMatchObject({ ok: true, cost: 4 * (kind === 'road' ? 100 : 200) + 150 });
      expect(money - w.finance.money).toBe(r.cost);
      expect(levels(w, 4)).toEqual([2, 2, 2, 2]);
      expect(w.map.heights[at(3)]).toBe(1);
      w.undo();
      expect(w.finance.money).toBe(money);
      expect(levels(w, 4)).toEqual([2, 1, 2, 2]);
    }
  });

  it('may be 3 deep and 5 long, with a ramp when the sides differ', () => {
    const w = ground([5, 2, 2, 2, 2, 2, 5], (map) => (map.heights[at(1)] = map.heights[at(9)] = 5));
    expect(w.buildRoad(line(w, 7))).toMatchObject({ ok: true, cost: 700 + 5 * 3 * 150 });
    expect(levels(w, 7)).toEqual([5, 5, 5, 5, 5, 5, 5]);
    const uneven = ground([3, 1, 2, 2], (map) => (map.heights[at(1)] = 3));
    // Raised by one, and it slopes down from the 3: the two sides are ramps.
    expect(uneven.buildRoad(line(uneven, 4)).ok).toBe(true);
    expect(levels(uneven, 4)).toEqual([3, 2, 2, 2]);
  });

  it('that are too deep or too long are left alone', () => {
    const deep = ground([6, 2, 6], (map) => (map.heights[at(1)] = map.heights[at(5)] = 6));
    expect(deep.buildRoad(line(deep, 3))).toMatchObject({ ok: false, reason: 'Too steep' });
    const long = ground([2, 1, 1, 1, 1, 1, 1, 2]);
    expect(long.buildRoad(line(long, 8)).ok).toBe(true);
    expect(levels(long, 8)).toEqual([2, 1, 1, 1, 1, 1, 1, 2]);
    // Wide valleys do not get a flat bottom either.
    const slopes = [6, 5, 4, 3, 2, 3, 4, 5, 6];
    const valley = ground(slopes, (map) => (map.heights[at(1)] = map.heights[at(11)] = 6));
    expect(valley.buildRoad(line(valley, 9)).ok).toBe(true);
    expect(levels(valley, 9)).toEqual(slopes);
  });

  it('give the same result step by step with the arrows', () => {
    for (const heights of [[2, 1, 2, 2], [2, 1, 0, 1, 2, 2], [5, 4, 3, 2, 1, 2, 3, 4, 5, 5], [2, 2, 1, 1, 2, 3, 3]]) {
      const drag = ground(heights);
      const step = ground(heights);
      expect(drag.buildRail(line(drag, heights.length)).ok).toBe(true);
      for (let k = 1; k < heights.length; k++) {
        const s = arrowStep(step, 'rail', at(1 + k), 1, 0);
        expect(step.buildRail(s.path).ok).toBe(true);
      }
      expect(levels(step, heights.length)).toEqual(levels(drag, heights.length));
    }
  });

  it('tell the arrows what they cost, but not when only passing by', () => {
    const w = ground([2, 1, 2, 2]);
    w.buildRoad([at(2), at(3)]);
    expect(arrowStep(w, 'road', at(3), 1, 0)).toMatchObject({ ok: true, raises: true, cost: 100 + 150 });
    // An old road through a hollow is raised by drawing over it, not by walking along it.
    const old = ground([2, 1, 2, 2]);
    old.buildRoad(line(old, 4));
    old.level[at(3)] = 1;
    expect(arrowStep(old, 'road', at(3), 1, 0)).toMatchObject({ builds: false, cost: 0 });
    expect(old.buildRoad(line(old, 4))).toMatchObject({ ok: true, cost: 150 });
  });

  it('are left alone where a side road, a street or a railway would be cut off', () => {
    const side = ground([2, 1, 2, 2]);
    side.map.heights[at(3, 6)] = 1;
    side.buildRoad(col(side.map, 3, 5, 6));
    expect(side.buildRoad(line(side, 4)).ok).toBe(true);
    expect(side.level[at(3)]).toBe(1);
    const rails = ground([2, 1, 2, 2]);
    rails.buildRail(col(rails.map, 3, 3, 7));
    const l = rails.level[at(3)];
    expect(rails.buildRoad(line(rails, 4)).ok).toBe(true);
    expect(rails.level[at(3)]).toBe(l);
    const town = ground([2, 2], (map) => addTown(map, 12, 12));
    for (let i = 0; i < W * W; i++) if (town.roads[i] !== 0) expect(town.level[i]).toBe(town.map.heights[i]);
  });

  it('are normal ground again when the road is removed, and stay raised in a saved game', () => {
    const w = ground([2, 1, 2, 2]);
    w.buildRoad(line(w, 4));
    expect(loadGame(JSON.parse(JSON.stringify(saveGame(w)))).level[at(3)]).toBe(2);
    w.demolish([at(3)]);
    expect(w.level[at(3)]).toBe(1);
    expect(w.buildRoad(line(w, 4)).ok).toBe(true);
    expect(w.level[at(3)]).toBe(2);
  });

  it('next to a bridge are filled up to the bank', () => {
    const w = ground([3, 0, 2, 3, 3], (map) => setWater(map, 3, 5, WaterKind.River));
    w.map.heights[at(3)] = 1;
    expect(w.buildRoad(line(w, 5)).ok).toBe(true);
    expect(levels(w, 5)[0]).toBe(3);
  });
});

describe('platforms', () => {
  it('are always level, raised to their highest tile', () => {
    const w = ground([2, 2, 1, 1, 2], (map) => (map.heights[at(1)] = 1));
    expect(w.placeStation(row(w.map, 5, 3, 5))).toMatchObject({ ok: true, cost: 3 * (1500 + 200) + 2 * 150 });
    expect(levels(w, 5)).toEqual([2, 2, 2, 2, 2]);
    w.undo();
    expect(levels(w, 5)).toEqual([2, 2, 1, 1, 2]);
  });

  it('are raised on track that is already there, and the track beside them follows', () => {
    const w = ground([1, 1, 1, 2, 2]);
    w.map.heights[at(1)] = 1;
    w.level[at(1)] = 1;
    w.buildRail(row(w.map, 5, 1, 6));
    expect(w.placeStation(row(w.map, 5, 4, 5)).ok).toBe(true);
    expect(levels(w, 5)).toEqual([1, 1, 2, 2, 2]);
    // The track beside it follows in steps of one.
    const slope = ground([1, 1, 1, 2, 3, 3], (map) => (map.heights[at(1)] = 1));
    slope.buildRail(row(slope.map, 5, 1, 7));
    expect(slope.placeStation(row(slope.map, 5, 4, 6))).toMatchObject({ ok: true, cost: 3 * 1500 + (2 + 1 + 1) * 150 });
    expect(levels(slope, 6)).toEqual([1, 2, 3, 3, 3, 3]);
    slope.undo();
    expect(levels(slope, 6)).toEqual([1, 1, 1, 2, 3, 3]);
    // Not where something else would be cut off.
    const steep = ground([1, 1, 2, 3, 3]);
    steep.buildRail(line(steep, 5));
    steep.buildRail(col(steep.map, 2, 4, 6));
    expect(steep.placeStation(row(steep.map, 5, 3, 5)).ok).toBe(false);
  });

  it('continue at the level of the station', () => {
    const w = ground([2, 2, 1, 3]);
    expect(w.placeStation(row(w.map, 5, 2, 3)).ok).toBe(true);
    expect(w.placeStation([at(4)]).ok).toBe(true);
    expect(w.level[at(4)]).toBe(2);
    expect(w.placeStation([at(5)])).toMatchObject({ ok: false, reason: 'The platform must be level with the station' });
  });
});

describe('depots', () => {
  it('are raised to the road or track beside them, at the price of a road', () => {
    for (const kind of ['road', 'rail'] as const) {
      // The line lies on 3, the ground beside it on 2.
      const w = ground([3, 3, 3, 3]);
      if (kind === 'road') w.buildRoad(line(w, 4));
      else w.buildRail(line(w, 4));
      w.map.heights[at(3, 6)] = 1;
      w.level[at(3, 6)] = 1;
      const money = w.finance.money;
      const r = w.placeDepot(at(3, 6), kind);
      expect(r).toMatchObject({ ok: true, cost: 1000 + 2 * 150 });
      expect(money - w.finance.money).toBe(r.cost);
      expect(w.level[at(3, 6)]).toBe(3);
      w.undo();
      expect(w.level[at(3, 6)]).toBe(1);
      expect(w.finance.money).toBe(money);
      // The ground is back to normal when it is removed.
      w.placeDepot(at(3, 6), kind);
      expect(w.demolish([at(3, 6)]).ok).toBe(true);
      expect(w.level[at(3, 6)]).toBe(1);
    }
  });

  it('choose the way in that needs no raising, and refuse a cliff', () => {
    const w = ground([3, 3, 3, 3]);
    w.buildRoad(line(w, 4));
    w.buildRoad(row(w.map, 7, 2, 5));
    expect(w.placeDepot(at(3, 6))).toMatchObject({ ok: true, cost: 1000 });
    expect(w.level[at(3, 6)]).toBe(2);
    const deep = ground([7, 7, 7, 7]);
    deep.buildRoad(line(deep, 4));
    expect(deep.placeDepot(at(3, 6)).ok).toBe(false);
  });

  it('from older saves are raised for free', () => {
    const w = ground([3, 3, 3, 3]);
    w.buildRoad(line(w, 4));
    w.placeDepot(at(3, 6));
    w.level[at(3, 6)] = 2;
    const old = saveGame(w);
    old.version = 5;
    const money = w.finance.money;
    const now = loadGame(JSON.parse(JSON.stringify(old)));
    expect(now.level[at(3, 6)]).toBe(3);
    expect(now.finance.money).toBe(money);
  });
});
