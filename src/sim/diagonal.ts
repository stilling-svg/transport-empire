/**
 * Diagonal roads and track. The map stays a plain grid: a staircase of bends
 * (east, south, east, south ...) simply counts as one straight diagonal line
 * through the tiles. It is shorter than going round the corners, so vehicles
 * get through a diagonal tile faster. The line stays straight where something
 * branches off, such as the way into a depot.
 *
 * Two diagonal tracks right beside each other share every other tile: each has
 * its own corner of it. The second one is kept in the lower half of the track
 * layer (see tunnels.ts), so the two never touch: a bend down there is such a
 * second track, while tunnels are always straight.
 */
import { DIRS } from './constants.ts';

/** Length of the line through a diagonal tile, in tiles. */
export const DIAGONAL_LENGTH = Math.SQRT1_2;

const BENDS = [3, 6, 9, 12] as const;
export const isBend = (bits: number): boolean => bits === 3 || bits === 6 || bits === 9 || bits === 12;
const isSingle = (bits: number): boolean => bits !== 0 && (bits & (bits - 1)) === 0;

/** The second diagonal track on a tile of the map, as the two sides it joins, or 0. */
export function twinOf(layer: Uint8Array, i: number): number {
  const size = layer.length >> 1;
  const bits = i < size ? layer[i + size]! : 0;
  return isBend(bits) ? bits : 0;
}

/** All sides that road or track on a tile leads to, with both tracks if there are two. */
export const allSides = (layer: Uint8Array, i: number): number => layer[i]! | twinOf(layer, i);

/** The sides of the road or track on tile `i` that is open to side `side`; the ground's own if none is. */
export function seenFrom(layer: Uint8Array, i: number, side: number): number {
  const bits = layer[i]!;
  return (bits & side) === 0 && (twinOf(layer, i) & side) !== 0 ? twinOf(layer, i) : bits;
}

/** The two sides a diagonal line runs between on a tile with a third side branching off, or 0. */
function lineWithBranch(layer: Uint8Array, width: number, i: number): number {
  const bits = layer[i]!;
  const branch = 15 - bits;
  if (!isSingle(branch)) return 0; // three sides are open
  for (const bend of BENDS) {
    if ((bits & bend) !== bend) continue;
    let clean = 0;
    let along = 0;
    let deadEnd = false;
    for (const d of DIRS) {
      if ((bits & d.bit) === 0) continue;
      const n = seenFrom(layer, i + d.dx + d.dy * width, d.opposite);
      if ((bend & d.bit) === 0) deadEnd = isSingle(n);
      else if (n === 15 - bend) clean++;
      else if ((n & (15 - bend)) === 15 - bend && n !== 15) along++;
    }
    // Next to a depot one side is enough; elsewhere it could be a straight road that a diagonal joins.
    if (clean > 0 && (clean + along === 2 || deadEnd)) return bend;
  }
  return 0;
}

/** The two sides (as direction bits) between which a tile is crossed diagonally, or 0. */
export function diagonalOf(layer: Uint8Array, width: number, i: number): number {
  const bits = layer[i]!;
  if (!isBend(bits)) return lineWithBranch(layer, width, i);
  if (i >= layer.length >> 1 || twinOf(layer, i) !== 0) return bits;
  // A bend whose neighbour along the line bends the opposite way.
  for (const d of DIRS) {
    if ((bits & d.bit) === 0) continue;
    const n = i + d.dx + d.dy * width;
    if (seenFrom(layer, n, d.opposite) === 15 - bits || lineWithBranch(layer, width, n) === 15 - bits) return bits;
  }
  return 0;
}

export function isDiagonal(layer: Uint8Array, width: number, i: number): boolean {
  return diagonalOf(layer, width, i) !== 0;
}

/** How far a vehicle drives to get through a tile, in tiles. */
export function tileLength(layer: Uint8Array, width: number, i: number): number {
  return isDiagonal(layer, width, i) ? DIAGONAL_LENGTH : 1;
}
