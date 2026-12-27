import { describe, expect, it } from 'vitest';
import atlas from '../src/assets/atlas.json' with { type: 'json' };
import { groundPieces } from '../src/render/tilePictures.ts';
import { crossingAt } from '../src/render/trackCrossings.ts';
import { pointOnChain } from '../src/render/vehiclePath.ts';
import { MapView } from '../src/render/view.ts';
import { findRoadPath } from '../src/sim/pathfinding.ts';
import { loadGame, saveGame } from '../src/sim/save.ts';
import { World } from '../src/sim/world.ts';
import { arrowStep } from '../src/ui/arrowPlan.ts';
import { tidyPaths } from '../src/ui/dragPath.ts';
import { flatMap, row } from './helpers.ts';

const W = 40;
const at = (x: number, y: number): number => y * W + x;
const names = new Set(Object.keys((atlas as { frames?: object }).frames ?? atlas));

function open(): World {
  const w = new World(flatMap(W, W));
  w.finance.money = 1e8;
  return w;
}

/** Presses the arrows one after the other; returns the tiles of the line. */
function arrows(w: World, x: number, y: number, steps: Array<[number, number]>): number[] {
  const line = [at(x, y)];
  for (const [dx, dy] of steps) {
    const s = arrowStep(w, 'rail', line[line.length - 1]!, dx, dy);
    expect(s).toMatchObject({ ok: true, builds: true });
    expect(w.buildRail(s.path).ok).toBe(true);
    line.push(...s.path.slice(1));
  }
  return line;
}

const crossings = (w: World): number[] => Array.from({ length: w.size }, (_, i) => i).filter((i) => crossingAt(w.rails, W, i, w.strokes));

function pictures(w: World): string[] {
  const out: string[] = [];
  for (const r of [0, 1, 2, 3] as const) {
    const view = new MapView(W, W, r);
    for (let u = 0; u < W; u++) for (let v = 0; v < W; v++) for (const [n] of groundPieces(w, view, u, v)) if (n.startsWith('rail')) out.push(n);
  }
  expect(out.filter((n) => !names.has(n))).toEqual([]);
  return out;
}

/** On its way along `line` a train never leaves the lines as drawn: at a crossing it goes from edge to edge. */
function keepsTo(w: World, line: readonly number[]): void {
  const way = { layer: w.rails, width: W, heights: w.level, crosses: true, strokes: w.strokes };
  const chain = [...line].reverse();
  for (let k = 1; k < chain.length - 1; k++) {
    if (!crossingAt(w.rails, W, chain[k]!, w.strokes)) continue;
    const [p, m, q] = [k - 0.499, k, k + 0.499].map((d) => pointOnChain(chain, d, way)) as [never, never, never] as Array<{ x: number; y: number }>;
    expect(Math.hypot((p!.x + q!.x) / 2 - m!.x, (p!.y + q!.y) / 2 - m!.y)).toBeLessThan(1e-3);
  }
}

describe('lines drawn over each other on a small space', () => {
  // The same on all sides of the compass: [along, across].
  const ways: Array<[[number, number], [number, number]]> = [
    [[1, 0], [0, 1]],
    [[0, 1], [1, 0]],
    [[-1, 0], [0, 1]],
    [[0, -1], [-1, 0]],
  ];
  for (const [a, c] of ways) {
    for (const times of [1, 2, 3, 4]) {
      it(`two lines that change places ${times} times cross instead of joining (${a})`, () => {
        const w = open();
        const lines = [1, -1].map((s) => {
          const start = s === 1 ? [18, 18] : [18 + c[0], 18 + c[1]];
          const over = Array.from({ length: times }, (_, k): [number, number] => {
            const t = k % 2 ? -s : s;
            return [a[0] + c[0] * t, a[1] + c[1] * t];
          });
          return arrows(w, start[0]!, start[1]!, [a, ...over, a]);
        });
        expect(crossings(w).length).toBeGreaterThanOrEqual(times === 1 ? 2 : times + 1);
        for (const l of lines) {
          expect(findRoadPath(w.rails, W, W, l[0]!, l[l.length - 1]!)).not.toBeNull();
          keepsTo(w, l);
        }
        expect(pictures(w).some((n) => n.startsWith('rail.x'))).toBe(true);
        // The same after saving and loading.
        const copy = loadGame(JSON.parse(JSON.stringify(saveGame(w))));
        expect(crossings(copy)).toEqual(crossings(w));
      });
    }
  }

  it('also with drags: the step to the side stays where the finger made it', () => {
    const w = open();
    const a = [at(13, 26), at(14, 26), at(15, 26), at(15, 27), at(16, 27), at(17, 27), at(18, 27)];
    const b = [at(13, 27), at(14, 27), at(15, 27), at(16, 27), at(16, 26), at(17, 26), at(18, 26)];
    expect(tidyPaths(a, W)[0]).toEqual(a);
    expect(tidyPaths(b, W)[0]).toEqual(b);
    // Whichever way a finger wavers there, the result is one clean step.
    expect(tidyPaths([at(13, 26), at(14, 26), at(14, 27), at(15, 27), at(15, 26), at(16, 26), at(16, 27), at(17, 27)], W)[0]).toEqual([at(13, 26), at(14, 26), at(15, 26), at(16, 26), at(16, 27), at(17, 27)]);
    for (const line of [a, [at(13, 27), at(14, 27), at(15, 27), at(15, 26), at(16, 26), at(17, 26), at(18, 26)]]) expect(w.buildRail(line).ok).toBe(true);
    expect(crossings(w)).toEqual([at(15, 26), at(15, 27)]);
  });

  it('a diagonal laid piece by piece over two that lie side by side is one line', () => {
    for (const offset of [0, 1]) {
      const w = open();
      const steps = (dx: number, n: number): Array<[number, number]> => Array.from({ length: n }, () => [dx, 1]);
      const first = arrows(w, 10, 10, steps(1, 8));
      const second = [at(12, 10), ...arrows(w, 12, 11, steps(1, 7))].slice(1);
      const across = arrows(w, 20 + offset, 10, steps(-1, 8));
      for (const l of [first, second, across]) expect(findRoadPath(w.rails, W, W, l[0]!, l[l.length - 1]!)).toHaveLength(l.length);
      expect(crossings(w).length).toBeGreaterThanOrEqual(3);
      pictures(w);
    }
  });

  it('switches still look like switches, and undo and removal forget the lines', () => {
    const w = open();
    expect(w.buildRail(row(w.map, 14, 4, 30)).ok).toBe(true);
    expect(w.buildSiding(row(w.map, 14, 10, 18)).ok).toBe(true);
    expect(w.buildRail([at(22, 14), at(22, 15), at(22, 16), at(23, 16)]).ok).toBe(true);
    expect(crossings(w)).toEqual([]);
    const before = w.strokes.slice();
    arrows(w, 24, 12, [[1, 1], [1, 1], [1, 1]]);
    expect(crossings(w).length).toBe(2);
    for (let k = 0; k < 3; k++) w.undo();
    expect(w.strokes).toEqual(before);
    const line = arrows(w, 24, 12, [[1, 1], [1, 1], [1, 1]]);
    expect(w.demolish([line[1]!, line[2]!, line[4]!, line[5]!]).ok).toBe(true);
    for (const i of line) if (w.rails[i] === 0) expect(w.strokes[i]).toBe(0);
    pictures(w);
  });
});
