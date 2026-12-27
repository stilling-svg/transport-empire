/**
 * Diagonal tracks right beside each other (GDD 5.1). They share every other
 * tile, each with its own corner; diagonal.ts explains how that is stored. This
 * file finds shared tiles where the two tracks were joined by accident, because
 * the second one was laid piece by piece or in an older version of the game, and
 * takes them apart.
 */
import { WaterKind } from '../mapgen/types.ts';
import { DIRS, dirBetween, dirInfo } from './constants.ts';
import { isBend, seenFrom, twinOf } from './diagonal.ts';
import { cutStroke, drawnSideBySide } from './strokes.ts';
import type { World } from './world.ts';

/** Whether the diagonal through the two sides `line` of tile `i` clearly goes on: 0 = no, else on how many sides. */
function goesOn(world: World, i: number, line: number): { real: number; ends: number } | null {
  const { width } = world.map;
  let [real, ends] = [0, 0];
  for (const d of DIRS) {
    if ((line & d.bit) === 0) continue;
    const n = seenFrom(world.rails, i + d.dx + d.dy * width, d.opposite);
    if (n === 15 - line) real++;
    else if ((n & (n - 1)) === 0) ends++;
    else if (n !== 5 && n !== 10 && !isBend(n)) return null; // a junction
  }
  return real > 0 ? { real, ends } : null;
}

/** The two diagonals side by side that a tile open to all sides really is, or null. */
function linesAt(world: World, i: number): [number, number] | null {
  const found = ([[3, 12], [6, 9]] as Array<[number, number]>).filter(([a, b]) => {
    const [p, q] = [goesOn(world, i, a), goesOn(world, i, b)];
    return p !== null && q !== null && p.real + p.ends + q.real + q.ends >= 3;
  });
  return found.length === 1 ? found[0]! : null;
}

/** The tiles a train is on, was on last and still has on its way. */
const wayOf = (v: World['vehicles'][number]): number[] => [...(v.behind !== undefined && v.behind >= 0 ? [v.behind] : []), ...[...v.trail].reverse(), ...(v.path[v.pathIndex] === v.tile ? [] : [v.tile]), ...v.path.slice(v.pathIndex)];

/** Whether a train uses tile `i` (a tile number of either track). */
export const onItsWay = (world: World, i: number): boolean => world.railReserved[i]! >= 0 || world.vehicles.some((v) => v.model === 'train' && wayOf(v).includes(i));

/** Takes tracks apart that run side by side over these tiles. A track that a train is on stays where it is. */
export function separateTracks(world: World, tiles: Iterable<number>): void {
  const { width } = world.map;
  for (const i of tiles) {
    if (world.rails[i] !== 15 || world.roads[i] !== 0 || world.map.water[i] !== WaterKind.None) continue;
    if (world.rails[i + world.size] !== 0 || world.roads[i + world.size] !== 0) continue;
    const lines = drawnSideBySide(world, i) ?? linesAt(world, i);
    if (!lines) continue;
    /** The sides that trains use here, one entry for each time. */
    const used: number[] = [];
    for (const v of world.vehicles) {
      if (v.model !== 'train') continue;
      const way = wayOf(v);
      way.forEach((t, k) => {
        if (t !== i) return;
        used.push([way[k - 1], way[k + 1]].reduce<number>((m, n) => m | (n === undefined || n === i ? 0 : dirBetween(width, i, world.surface(n))), 0));
      });
    }
    const [first, second] = lines;
    const top = used.every((s) => (s & ~first) === 0) ? first : used.every((s) => (s & ~second) === 0) ? second : 0;
    if (top === 0) continue; // a train turns from one to the other here
    world.rails[i] = top;
    world.rails[i + world.size] = 15 - top;
    world.dirty.add(i);
  }
}

/** Takes a side away from the track on tile `n`. Of two tracks side by side, the one that is cut goes from the tile. */
export function cutSide(world: World, n: number, bit: number): void {
  const { rails, size } = world;
  cutStroke(world, n, bit);
  const second = twinOf(rails, n);
  if (second === 0) {
    rails[n] = rails[n]! & ~bit;
    return;
  }
  const line = (second & bit) !== 0 ? second : rails[n]!;
  if (line === rails[n]) rails[n] = second;
  rails[n + size] = 0;
  const other = dirInfo(line & ~bit);
  const next = n + other.dx + other.dy * world.map.width;
  cutSide(world, next, other.opposite);
  world.dirty.add(next);
}
