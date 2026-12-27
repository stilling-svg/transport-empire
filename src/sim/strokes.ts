/**
 * How track was laid. The track layer only knows which tiles are joined. That is
 * not enough where lines cross on a small space: four tiles in a square look the
 * same whether they are a loop or two diagonals over each other. So every tile
 * also remembers which of its sides were joined in one go, as the player drew
 * them ("strokes"), and which sides are the loose end of a line.
 *
 * Strokes never decide where trains can go, only how track is drawn and
 * followed. Track from older saves has none and is judged by its shape.
 */
import { dirBetween } from './constants.ts';
import { isBend, twinOf } from './diagonal.ts';
import type { RoadState } from './roads.ts';
import type { World } from './world.ts';

/** The ways to join two sides of a tile; the first six bits of a stroke mask. */
const PAIRS = [3, 5, 6, 9, 10, 12] as const;
/** The loose ends come after them, as side bits. */
const ENDS = 8;

/** The pairs of sides that lines on tile `i` were drawn through, as far as the track is still there. */
export function pairsOn(layer: Uint8Array, strokes: Uint16Array, i: number): number[] {
  const bits = layer[i]!;
  return PAIRS.filter((p, k) => strokes[i]! & (1 << k) && (bits & p) === p);
}

/** Those pairs if they account for all of the track on a tile and there are several, else null. */
export function linesDrawn(layer: Uint8Array, strokes: Uint16Array, i: number): number[] | null {
  const pairs = pairsOn(layer, strokes, i);
  return pairs.length > 1 && pairs.reduce((m, p) => m | p, 0) === layer[i] ? pairs : null;
}

/** The loose end of a line on tile `i`, as a side, or 0 if there is none or more than one. */
export function looseEnd(world: RoadState, i: number): number {
  const bits = world.rails[i]!;
  const ends = strokesOf(world, i) >> ENDS & bits;
  return (ends & (ends - 1)) === 0 ? ends : 0;
}

/** The strokes of a tile; where none were kept, simple track speaks for itself. */
function strokesOf(world: RoadState, i: number): number {
  const known = world.strokes[i]!;
  const bits = world.rails[i]!;
  if (known !== 0 || bits === 0) return known;
  const pair = PAIRS.indexOf(bits as 3);
  return pair >= 0 ? 1 << pair : (bits & (bits - 1)) === 0 ? bits << ENDS : 0;
}

/** Remembers a line drawn over `path`. Call it before the track itself is laid. */
export function recordStroke(world: World, path: readonly number[]): void {
  const { width } = world.map;
  path.forEach((i, k) => {
    let mask = strokesOf(world, i);
    const sides = [path[k - 1], path[k + 1]].reduce<number>((m, n) => m | (n === undefined ? 0 : dirBetween(width, i, n)), 0);
    let line = sides;
    if ((sides & (sides - 1)) === 0) {
      // The line starts or stops here: it goes on from a loose end, or becomes one.
      const end = looseEnd(world, i);
      if (end !== 0 && end !== sides) {
        line = end | sides;
        mask &= ~(end << ENDS);
      } else mask |= sides << ENDS;
    }
    const pair = PAIRS.indexOf(line as 3);
    if (pair >= 0) mask |= 1 << pair;
    world.strokes[i] = mask;
  });
}

/** Forgets the lines through a side of a tile that is taken away; what was on the other side becomes a loose end. */
export function cutStroke(world: World, i: number, side: number): void {
  let mask = strokesOf(world, i) & ~(side << ENDS);
  PAIRS.forEach((p, k) => {
    if ((mask & (1 << k)) === 0 || (p & side) === 0) return;
    mask &= ~(1 << k);
    const other = p & ~side;
    if (!PAIRS.some((q, n) => mask & (1 << n) && q & other)) mask |= other << ENDS;
  });
  world.strokes[i] = mask;
}

/** Whether a tile was drawn as two diagonals beside each other; null if its strokes do not tell. */
export function drawnSideBySide(world: World, i: number): [number, number] | false | null {
  if (twinOf(world.rails, i)) return null;
  const lines = linesDrawn(world.rails, world.strokes, i);
  if (!lines) return null;
  const [a, b] = lines as [number, number];
  return lines.length === 2 && isBend(a) && a + b === 15 ? [a, b] : false;
}
