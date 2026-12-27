import { describe, expect, it } from 'vitest';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { signalsOf } from '../src/render/signals.ts';
import { groundPieces } from '../src/render/tilePictures.ts';
import { pointOnChain } from '../src/render/vehiclePath.ts';
import { MapView } from '../src/render/view.ts';
import { TICKS_PER_DAY } from '../src/sim/constants.ts';
import { twinOf } from '../src/sim/diagonal.ts';
import { findRoadPath } from '../src/sim/pathfinding.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { World } from '../src/sim/world.ts';
import { flatMap, row } from './helpers.ts';

const W = 48;
const at = (x: number, y: number): number => y * W + x;
/** A diagonal of `n` steps, down and to the right (or left); `first` is the way it starts. */
const stairs = (x: number, y: number, n: number, dx: 1 | -1 = 1): number[] => {
  const out = [at(x, y)];
  for (let k = 0; k < n; k++) out.push(at((x += dx), y), at(x, ++y));
  return out;
};
const names = new Set(Object.keys((atlas as { frames?: object }).frames ?? atlas));

function open(): World {
  const w = new World(flatMap(W, W));
  w.finance.money = 1e8;
  return w;
}
const lay = (w: World, ...lines: number[][]): World => {
  for (const l of lines) expect(w.buildRail(l)).toMatchObject({ ok: true });
  return w;
};
const route = (w: World, a: number, b: number): number[] | null => findRoadPath(w.rails, W, W, a, b);

function pictures(w: World): string[] {
  const out: string[] = [];
  for (const r of [0, 1, 2, 3] as const) {
    const view = new MapView(W, W, r);
    for (let u = 0; u < W; u++) for (let v = 0; v < W; v++) for (const [n] of groundPieces(w, view, u, v)) if (n.startsWith('rail')) out.push(n);
  }
  expect(out.filter((n) => !names.has(n))).toEqual([]);
  return out;
}

/** Checks that a train on `path` keeps to one straight line, apart from its first and last tile. */
function straight(w: World, path: readonly number[]): void {
  const way = { layer: w.rails, width: W, heights: w.level, crosses: true };
  const chain = [...path].reverse();
  const points = Array.from({ length: (chain.length - 3) * 10 }, (_, k) => pointOnChain(chain, 1.5 + k / 10, way));
  const [p, q] = [points[0]!, points[points.length - 1]!];
  const l = Math.hypot(q.x - p.x, q.y - p.y);
  for (const r of points) expect(Math.abs((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / l).toBeLessThan(1e-6);
}

describe('diagonal tracks right beside each other', () => {
  for (const dx of [1, -1] as const) {
    it(`stay two tracks (${dx})`, () => {
      const [a, b] = [stairs(20, 8, 10, dx), stairs(20 + dx, 8, 10, dx)];
      const w = lay(open(), a);
      // The first and last tile of the drag lie on the other track; start and end clear of it.
      const second = b.slice(1);
      const plan = w.planRail(second);
      expect(plan.cost).toBe(second.length * 200 - (a.includes(second[second.length - 1]!) ? 200 : 0));
      lay(w, second);
      const shared = a.filter((i) => twinOf(w.rails, i));
      expect(shared.length).toBeGreaterThan(8);
      expect([...w.rails.subarray(0, w.size)].filter((x) => x === 15).length).toBe(0);
      expect(signalsOf(w)).toEqual([]);
      straight(w, route(w, a[0]!, a[a.length - 1]!)!);
      expect(route(w, a[0]!, a[a.length - 1]!)).toEqual(a.map((i) => i));
      // From one track to the other there is no way.
      expect(route(w, a[0]!, second[0]!)).toBeNull();
      expect(pictures(w).filter((n) => n === 'rail.x3-12' || n === 'rail.x6-9').length).toBe(4 * shared.length);
      const money = w.finance.money;
      expect(w.undo()).toBe(true);
      expect(w.finance.money).toBeGreaterThan(money);
      expect(a.some((i) => twinOf(w.rails, i))).toBe(false);
    });
  }

  for (const offset of [0, 1]) {
    it(`three of them, and laid piece by piece as with the arrows (from tile ${offset})`, () => {
      const a = stairs(10, 6, 12);
      const w = lay(open(), a);
      const b = stairs(11, 6, 12).slice(1);
      if (offset) lay(w, b.slice(0, 2));
      let end = offset;
      for (; end + 2 < b.length; end += 2) lay(w, b.slice(end, end + 3));
      // The last piece may end on the other track; then it is joined there, like any track that ends on another.
      const last = twinOf(w.rails, b[end]!) || !a.includes(b[end]!) ? end : end - 1;
      expect(route(w, b[0]!, b[last]!)).toHaveLength(last + 1);
      straight(w, route(w, b[0]!, b[last]!)!);
      const c = stairs(12, 6, 11).slice(1, -1);
      lay(w, c);
      const shared = b.filter((i) => c.includes(i) && twinOf(w.rails, i));
      expect(shared.length).toBeGreaterThan(8);
      expect(route(w, c[0]!, b[0]!)).toBeNull();
      pictures(w);
    });
  }

  it('trains on both at once do not wait for each other', () => {
    const w = open();
    const [a, b] = [stairs(8, 8, 16), stairs(9, 8, 16).slice(1)];
    lay(w, a, b);
    // Stations at the ends, away from the other track.
    lay(w, [a[0]!, at(7, 8), at(6, 8), at(5, 8), at(4, 8), at(3, 8)], [b[0]!, at(10, 7), at(10, 6), at(10, 5), at(10, 4), at(10, 3)]);
    const [ea, eb] = [a[a.length - 1]!, b[b.length - 1]!];
    lay(w, [ea, ea + W, ea + 2 * W, ea + 3 * W, ea + 4 * W, ea + 5 * W], [eb, eb + 1, eb + 2, eb + 3, eb + 4, eb + 5]);
    for (const s of [row(w.map, 8, 3, 5), [at(10, 3), at(10, 4), at(10, 5)], [ea + 3 * W, ea + 4 * W, ea + 5 * W], [eb + 3, eb + 4, eb + 5]]) expect(w.placeStation(s)).toMatchObject({ ok: true });
    const [a1, b1, a2, b2] = [...w.stops.keys()] as [number, number, number, number];
    expect(w.placeDepot(at(6, 7), 'rail').ok).toBe(true);
    expect(w.placeDepot(at(11, 6), 'rail').ok).toBe(true);
    const [d1, d2] = [...w.depots.keys()] as [number, number];
    const [t1, t2] = [w.buyTrain(d1, 'coal', 4)!, w.buyTrain(d2, 'coal', 4)!];
    expect(w.setRoute(t1.id, [a2, a1]).ok).toBe(true);
    expect(w.setRoute(t2.id, [b2, b1]).ok).toBe(true);
    let both = 0;
    let undone = false;
    for (let k = 0; k < 200 * TICKS_PER_DAY; k++) {
      w.step();
      expect([t1.state, t2.state]).not.toContain('lost');
      const under = [t1, t2].map((t) => [t.tile, ...t.trail].map((i) => w.surface(i)));
      if (under[0]!.some((i) => under[1]!.includes(i))) {
        both++;
        if (!undone) {
          undone = true;
          // Neither track can be removed below a train, seen from either.
          expect(w.demolish([under[0]!.find((i) => under[1]!.includes(i))!]).ok).toBe(false);
          const copy = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
          for (let q = 0; q < 500; q++) copy.step();
          expect(copy.vehicles.every((v) => v.state !== 'lost')).toBe(true);
        }
      }
    }
    expect(both).toBeGreaterThan(0);
    expect(t1.arrivals).toBeGreaterThan(3);
    expect(t2.arrivals).toBeGreaterThan(3);
  });

  it('removing a tile takes both tracks there and leaves no loose ends', () => {
    const [a, b] = [stairs(10, 8, 10), stairs(11, 8, 10).slice(1)];
    const w = lay(open(), a, b);
    const shared = a.filter((i) => twinOf(w.rails, i));
    expect(w.demolish([shared[4]!]).ok).toBe(true);
    // One tile of only the first track: the second stays whole.
    const own = a.find((i, k) => k > 4 && !twinOf(w.rails, i) && a.indexOf(i) > a.indexOf(shared[6]!))!;
    expect(w.demolish([own]).ok).toBe(true);
    for (let i = 0; i < w.size; i++) {
      for (const layer of [i, i + w.size]) {
        for (const [bit, step, back] of [[1, -W, 4], [2, 1, 8], [4, W, 1], [8, -1, 2]] as const) {
          if ((w.rails[layer]! & bit) === 0) continue;
          expect(((w.rails[i + step]! | w.rails[i + step + w.size]!) & back) !== 0).toBe(true);
        }
      }
    }
    pictures(w);
  });

  it('a straight track across both joins them there, and everything still leads on', () => {
    for (const y of [12, 13]) {
      const [a, b] = [stairs(10, 6, 12), stairs(11, 6, 12).slice(1)];
      const w = lay(open(), a, b);
      const across = row(w.map, y, 4, 30);
      lay(w, across);
      expect(route(w, across[0]!, across[across.length - 1]!)).toEqual(across);
      straight(w, across);
      for (const l of [a, b]) {
        const path = route(w, l[0]!, l[l.length - 1]!)!;
        expect(path.length).toBe(l.length);
        straight(w, path);
      }
      pictures(w);
    }
  });

  it('are taken apart in games saved before', () => {
    const [a, b] = [stairs(10, 8, 10), stairs(11, 8, 10).slice(1)];
    const w = lay(open(), a, b);
    for (let i = 0; i < w.size; i++) {
      w.rails[i] = w.rails[i]! | w.rails[i + w.size]!;
      w.rails[i + w.size] = 0;
    }
    expect(route(w, a[0]!, b[0]!)).not.toBeNull();
    const save = { ...saveGame(w), version: 6 };
    const copy = loadGame(JSON.parse(JSON.stringify(save)));
    expect(route(copy, a[0]!, b[0]!)).toBeNull();
    expect(copy.rails.subarray(0, w.size).filter((x) => x === 15).length).toBe(0);
    // Real crossings stay as they are.
    const x = lay(open(), row(w.map, 10, 4, 30), Array.from({ length: 20 }, (_, k) => at(12, 4 + k)));
    const y = loadGame(JSON.parse(JSON.stringify({ ...saveGame(x), version: 6 })));
    expect(y.rails[at(12, 10)]).toBe(15);
  });
});
