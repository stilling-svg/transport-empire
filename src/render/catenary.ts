/** The wires above electric track: the contact wire and the cable that carries it, as lines in world pixels. */
import { diagonalOf, twinOf } from '../sim/diagonal.ts';
import { deckOf } from '../sim/flyover.ts';
import type { World } from '../sim/world.ts';
import { HEIGHT_STEP, TILE_H, TILE_W } from './iso.ts';
import type { MapView } from './view.ts';

/** How high the wires hang above the rails, in map pixels. */
const CONTACT = 8.3;
const CABLE = 10.4;

/** Middle of each side of a tile, by direction bit. */
const SIDE: Record<number, readonly [number, number]> = { 1: [0.5, 0], 2: [1, 0.5], 4: [0.5, 1], 8: [0, 0.5] };

/** The ways through a tile, each as two ends (null = the middle). */
function ways(bits: number, diagonal: number): Array<[number, number]> {
  if (diagonal) {
    const rest = [1, 2, 4, 8].filter((b) => (bits & b) !== 0 && (diagonal & b) === 0);
    const ends = [1, 2, 4, 8].filter((b) => (diagonal & b) !== 0);
    return [[ends[0]!, ends[1]!], ...rest.map((b): [number, number] => [b, 0])];
  }
  const out: Array<[number, number]> = [];
  if ((bits & 5) === 5) out.push([1, 4]);
  if ((bits & 10) === 10) out.push([2, 8]);
  const used = out.reduce((m, [a, b]) => m | a | b, 0);
  const rest = [1, 2, 4, 8].filter((b) => (bits & b) !== 0 && (used & b) === 0);
  if (rest.length === 2) out.push([rest[0]!, rest[1]!]);
  else for (const b of rest) out.push([b, 0]);
  return out;
}

export function catenaryLines(world: World, view: MapView): number[][] {
  const { width } = world.map;
  const out: number[][] = [];
  const draw = (i: number, bits: number, diagonal: number, h: number): void => {
    const [x, y] = [i % width, Math.floor(i / width)];
    /** Height of the rails at a side: halfway up to a neighbour one step higher or lower. */
    const at = (side: number): number => {
      if (side === 0) return h;
      const n = i + (side === 1 ? -width : side === 4 ? width : side === 2 ? 1 : -1);
      const there = world.rails[n] !== 0 ? world.level[n]! : h;
      return Math.abs(there - h) === 1 ? Math.max(there, h) : h;
    };
    for (const [a, b] of ways(bits, diagonal)) {
      const p = a ? SIDE[a]! : ([0.5, 0.5] as const);
      const q = b ? SIDE[b]! : ([0.5, 0.5] as const);
      const [ha, hb] = [at(a), at(b)];
      const curve = a !== 0 && b !== 0 && !diagonal && (a | b) !== 5 && (a | b) !== 10;
      for (const [z, sag] of [[CONTACT, 0], [CABLE, 1.2]] as const) {
        const line: number[] = [];
        const steps = curve || sag > 0 ? 4 : 1;
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          // A bend is a curve pulled towards the middle of the tile.
          const m = curve ? 2 * t * (1 - t) : 0;
          const px = curve ? p[0] * (1 - t) ** 2 + 0.5 * m + q[0] * t * t : p[0] + (q[0] - p[0]) * t;
          const py = curve ? p[1] * (1 - t) ** 2 + 0.5 * m + q[1] * t * t : p[1] + (q[1] - p[1]) * t;
          const { u, v } = view.pointToView(x + px, y + py);
          const lift = (ha + (hb - ha) * t) * HEIGHT_STEP + z - sag * 4 * t * (1 - t);
          line.push((u - v) * (TILE_W / 2), (u + v) * (TILE_H / 2) - lift);
        }
        out.push(line);
      }
    }
  };
  for (let i = 0; i < world.size; i++) {
    const below = i + world.size;
    if (world.wires[i] !== 0 && world.rails[i] !== 0) draw(i, world.rails[i]!, diagonalOf(world.rails, width, i), world.level[i]!);
    if (world.wires[below] === 0) continue;
    const twin = twinOf(world.rails, i);
    if (twin) draw(i, twin, twin, world.level[i]!);
    else if (deckOf(world, i)) draw(i, deckOf(world, i), 0, world.tunnelHeight[i]!);
  }
  return out;
}
