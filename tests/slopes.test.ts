import { describe, expect, it } from 'vitest';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { rampShape } from '../src/art/ramps.ts';
import { World } from '../src/sim/world.ts';
import { canTilt, groundHeight, rampAt } from '../src/render/slopes.ts';
import { groundPieces } from '../src/render/tilePictures.ts';
import { pointOnChain, tiltAt } from '../src/render/vehiclePath.ts';
import { MapView } from '../src/render/view.ts';
import { col, flatMap, row } from './helpers.ts';

const W = 24;
const at = (x: number, y = 5): number => y * W + x;
function hill(heights: readonly number[]): World {
  const map = flatMap(W, W);
  heights.forEach((h, k) => (map.heights[at(2 + k)] = h));
  const w = new World(map);
  w.finance.money = 1e6;
  return w;
}
const same = (m: number): number => m;

describe('ramps', () => {
  it('lie on the lower tile and point up', () => {
    const w = hill([1, 1, 2, 2, 1]);
    w.map.heights[at(7)] = 1;
    expect(w.buildRoad(row(w.map, 5, 2, 7)).ok).toBe(true);
    expect([2, 3, 4, 5, 6, 7].map((x) => rampAt(w, at(x), same))).toEqual([null, 'f2.8', null, null, 'f8.2', null]);
    // Stops stay level.
    expect(w.placeStop(at(6)).ok).toBe(true);
    expect(canTilt(w, at(6))).toBe(false);
  });

  it('have a picture for every crossing, bend and side, in every view', () => {
    const names = new Set(Object.keys((atlas as { frames?: object }).frames ?? atlas));
    for (let bits = 1; bits < 16; bits++) {
      for (let high = 1; high < 16; high++) {
        if (high & ~bits) continue;
        const shape = rampShape(bits, high);
        for (const name of [`ramp.grass.${shape}`, `ramp.paving.${shape}`, `ramp.desert.${shape}`, `ramp.rock.${shape}`, `road.${bits}.${shape}`, `street.${bits}.${shape}`, `rail.${bits}.${shape}`]) expect(names.has(name), name).toBe(true);
      }
    }
    const w = hill([1, 1, 2, 2]);
    w.buildRail([...row(w.map, 5, 2, 4), at(4, 6)]);
    for (const r of [0, 1, 2, 3] as const) {
      const view = new MapView(W, W, r);
      for (let u = 0; u < W; u++) for (let v = 0; v < W; v++) for (const [name] of groundPieces(w, view, u, v)) expect(names.has(name), name).toBe(true);
    }
  });

  it('raised ground is drawn at the height of the road, with sides', () => {
    const w = hill([2, 1, 2]);
    w.map.heights[at(1)] = w.map.heights[at(5)] = 2;
    w.buildRoad(row(w.map, 5, 2, 4));
    expect(groundHeight(w, at(3))).toBe(2);
    const names = groundPieces(w, new MapView(W, W), 3, 5).map(([n]) => n);
    expect(names.some((n) => n.startsWith('cliff.left'))).toBe(true);
    expect(names.some((n) => n.startsWith('ramp'))).toBe(false);
  });

  it('are driven up and down without jumps, also round bends, over crossroads and at dead ends', () => {
    const w = hill([1, 1, 2, 3, 3, 2, 1, 1]);
    for (let x = 0; x < W; x++) if (w.map.heights[at(x, 6)] === 1) w.map.heights[at(x, 6)] = Math.max(1, w.map.heights[at(x)]!);
    w.buildRoad([...row(w.map, 5, 2, 9), at(9, 6)]);
    w.buildRoad(col(w.map, 4, 3, 7));
    const way = { layer: w.roads, width: W, heights: w.level, flat: (i: number) => !canTilt(w, i) };
    const there = [...row(w.map, 5, 2, 9), at(9, 6)];
    const chains = [there, there.slice().reverse(), [...row(w.map, 5, 2, 4), at(4, 4), at(4, 3)], [at(3), at(2), at(3), at(4), at(5)], [at(4), at(3), at(4)], [at(4), at(5), at(4)]];
    for (const chain of chains) {
      let last = pointOnChain(chain, 0, way).h;
      let top = last;
      for (let d = 0.02; d < chain.length - 1; d += 0.02) {
        const { h } = pointOnChain(chain, d, way);
        expect(Math.abs(h - last), `${chain.join()} at ${d}`).toBeLessThan(0.06);
        last = h;
        top = Math.max(top, h);
      }
      expect(top).toBeLessThanOrEqual(3);
    }
  });

  it('tilt what drives over them, nose up on the way up and down on the way down', () => {
    const w = hill([1, 1, 2, 2]);
    const road = row(w.map, 5, 2, 5);
    w.buildRoad(road);
    const way = { layer: w.roads, width: W, heights: w.level };
    const tilt = (chain: number[], d: number): string => tiltAt(chain, d, way, pointOnChain(chain, d, way));
    // Chains run from the front backwards; the ramp is on the second tile.
    const up = [...road].reverse();
    expect([0, 1, 2, 3].map((d) => tilt(up, d))).toEqual(['', '', '.u', '']);
    expect([0, 1, 2, 3].map((d) => tilt(road, d))).toEqual(['', '.d', '', '']);
  });
});
