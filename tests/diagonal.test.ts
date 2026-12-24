import { describe, expect, it } from 'vitest';
import { pointOnChain } from '../src/render/vehiclePath.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { diagonalOf, isDiagonal } from '../src/sim/diagonal.ts';
import { findRoadPath } from '../src/sim/pathfinding.ts';
import { World } from '../src/sim/world.ts';
import { extendPath, tidyPaths } from '../src/ui/dragPath.ts';
import { col, flatMap, row } from './helpers.ts';

const W = 40;

/** A staircase from (x, y), `n` steps east and south. */
function stairs(x: number, y: number, n: number): number[] {
  const out = [y * W + x];
  for (let k = 1; k <= n; k++) out.push((y + k - 1) * W + x + k, (y + k) * W + x + k);
  return out;
}

describe('diagonal roads and track', () => {
  it('are staircases of bends; single corners and U-turns stay round', () => {
    const w = new World(flatMap(W, W));
    const line = stairs(5, 5, 4);
    w.buildRoad(line);
    expect(line.slice(1, -1).every((i) => isDiagonal(w.roads, W, i))).toBe(true);
    expect(isDiagonal(w.roads, W, line[0]!)).toBe(false);
    w.buildRoad([...row(w.map, 20, 5, 9), ...col(w.map, 9, 21, 22), 22 * W + 8, 22 * W + 7]);
    expect([20 * W + 9, 22 * W + 9].some((i) => isDiagonal(w.roads, W, i))).toBe(false);
  });

  it('cost the same per tile as straight ones', () => {
    const w = new World(flatMap(W, W));
    const straight = w.planRoad(row(w.map, 5, 5, 13));
    const diagonal = w.planRoad(stairs(5, 5, 4));
    expect(diagonal.tiles.length).toBe(straight.tiles.length);
    expect(diagonal.cost).toBe(straight.cost);
  });

  it('get vehicles there sooner and are preferred by the route finder', () => {
    const w = new World(flatMap(W, W));
    const line = stairs(5, 5, 10);
    w.buildRoad(line);
    w.buildRoad([...row(w.map, 5, 5, 15), ...col(w.map, 15, 6, 15)]);
    expect(findRoadPath(w.roads, W, W, line[0]!, line.at(-1)!)).toEqual(line);

    const days = (path: number[], ends: [number, number]): number => {
      const x = new World(flatMap(W, W));
      x.finance.money = 1e6;
      expect(x.buildRoad(path).ok).toBe(true);
      expect(x.placeStop(ends[0], 'bus').ok).toBe(true);
      expect(x.placeStop(ends[1], 'bus').ok).toBe(true);
      expect(x.placeDepot(path[2]! - W).ok).toBe(true);
      const bus = x.buyVehicle([...x.depots.keys()][0]!, 'bus', 'passengers')!;
      x.setRoute(bus.id, [...x.stops.keys()]);
      let t = 0;
      while (bus.arrivals < 5 && t < 400 * TICKS_PER_DAY) {
        bus.brokenTicks = 0;
        x.step();
        t++;
      }
      expect(bus.arrivals).toBe(5);
      return t;
    };
    const lead = row(w.map, 5, 1, 5);
    const bent = [...lead, ...row(w.map, 5, 6, 15), ...col(w.map, 15, 6, 18)];
    const slanted = [...lead, ...stairs(5, 5, 10).slice(1), ...col(w.map, 15, 16, 18)];
    expect(slanted.length).toBe(bent.length);
    expect(days(slanted, [lead[0]!, slanted.at(-1)!])).toBeLessThan(days(bent, [lead[0]!, bent.at(-1)!]) * 0.95);
  });

  it('are driven in a straight line', () => {
    const w = new World(flatMap(W, W));
    const line = stairs(5, 5, 4);
    w.buildRoad(line);
    const way = { layer: w.roads, width: W, heights: w.map.heights };
    const chain = line.slice().reverse();
    for (let d = 0.6; d < chain.length - 1.6; d += 0.1) {
      const p = pointOnChain(chain, d, way);
      expect(p.x - p.y).toBeCloseTo(0.5, 6);
      expect(p.dx).toBeCloseTo(p.dy, 6);
    }
  });
});

describe('what branches off a diagonal', () => {
  const N = W * W;
  const depots = (kind: 'road' | 'rail', tile: (line: number[]) => number): { w: World; line: number[]; layer: Uint8Array } => {
    const w = new World(flatMap(W, W));
    w.finance.money = 1e6;
    const line = stairs(5, 5, 6);
    expect((kind === 'road' ? w.buildRoad(line) : w.buildRail(line)).ok).toBe(true);
    expect(w.placeDepot(tile(line), kind).ok).toBe(true);
    return { w, line, layer: kind === 'road' ? w.roads : w.rails };
  };

  it('leaves the line straight, with a depot on either side and near its ends', () => {
    for (const kind of ['road', 'rail'] as const) {
      const before = new World(flatMap(W, W));
      before.finance.money = 1e6;
      const plain = stairs(5, 5, 6);
      if (kind === 'road') before.buildRoad(plain);
      else before.buildRail(plain);
      const was = kind === 'road' ? before.roads : before.rails;
      for (let k = 1; k < plain.length - 1; k++) {
        for (const d of [1, -1, W, -W]) {
          const spot = plain[k]! + d;
          if (plain.includes(spot)) continue;
          const { layer, line } = depots(kind, () => spot);
          for (const i of line.slice(1, -1)) expect(diagonalOf(layer, W, i), `${kind} ${k} ${d}`).toBe(diagonalOf(was, W, i));
        }
      }
    }
  });

  it('is not seen in ordinary crossroads and side roads', () => {
    const w = new World(flatMap(W, W));
    w.finance.money = 1e6;
    for (const y of [4, 5, 8]) w.buildRoad(row(w.map, y, 2, 12));
    for (const x of [4, 5, 8]) w.buildRoad(col(w.map, x, 2, 12));
    for (let i = 0; i < N; i++) expect(diagonalOf(w.roads, W, i)).toBe(0);
    // A diagonal that joins a straight road does not bend it.
    const j = new World(flatMap(W, W));
    j.finance.money = 1e6;
    j.buildRoad(row(j.map, 5, 2, 12));
    j.buildRoad([5 * W + 6, ...stairs(6, 6, 4)]);
    for (let x = 2; x <= 12; x++) expect(diagonalOf(j.roads, W, 5 * W + x)).toBe(0);
  });

  it('is reached by a smooth way in from both directions', () => {
    const { w, line, layer } = depots('road', (l) => (l.includes(l[5]! + 1) ? l[5]! - 1 : l[5]! + 1));
    const depot = [...w.depots.values()][0]!.tile;
    const at = line.findIndex((i) => layer[i]! !== 0 && [1, -1, W, -W].some((d) => i + d === depot) && line.includes(i));
    const way = { layer, width: W, heights: w.level };
    for (const chain of [[...line.slice(0, at + 1), depot], [...line.slice(at).reverse(), depot], line]) {
      let last = pointOnChain(chain, 0, way);
      for (let d = 0.02; d < chain.length - 1; d += 0.02) {
        const p = pointOnChain(chain, d, way);
        expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(0.04);
        last = p;
      }
    }
  });
});

describe('tidying a drag', () => {
  const drag = (points: Array<[number, number]>): number[] => {
    const path: number[] = [];
    for (const [x, y] of points) extendPath(path, y * W + x, W);
    return path;
  };

  it('turns a slanted, wobbly finger into a clean diagonal', () => {
    const raw = drag([[2, 2], [4, 3], [5, 5], [7, 6], [8, 8]]);
    const [best] = tidyPaths(raw, W);
    expect(best!.length).toBe(13);
    const steps = best!.slice(1).map((i, k) => i - best![k]!);
    for (let k = 2; k < steps.length; k++) expect(steps[k]).toBe(steps[k - 2]);
  });

  it('keeps straight lines, right angles and both ends', () => {
    for (const points of [[[2, 2], [12, 2]], [[2, 2], [12, 2], [12, 9]], [[2, 5], [2, 4], [10, 4], [10, 5]]] as Array<Array<[number, number]>>) {
      const raw = drag(points);
      for (const p of tidyPaths(raw, W)) expect(p).toEqual(raw);
    }
    const raw = drag([[2, 9], [9, 7], [14, 1], [20, 1]]);
    for (const p of tidyPaths(raw, W)) {
      expect([p[0], p.at(-1)]).toEqual([raw[0], raw.at(-1)]);
      for (let k = 1; k < p.length; k++) expect([1, W]).toContain(Math.abs(p[k]! - p[k - 1]!));
    }
  });
});
