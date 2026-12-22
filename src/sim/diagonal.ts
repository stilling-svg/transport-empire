/**
 * Diagonal roads and track. The map stays a plain grid: a staircase of bends
 * (east, south, east, south ...) simply counts as one straight diagonal line
 * through the tiles. It is shorter than going round the corners, so vehicles
 * get through a diagonal tile faster.
 */
import { DIRS } from './constants.ts';

/** Length of the line through a diagonal tile, in tiles. */
export const DIAGONAL_LENGTH = Math.SQRT1_2;

/** A tile with one bend whose neighbour along the line bends the opposite way. */
export function isDiagonal(layer: Uint8Array, width: number, i: number): boolean {
  const bits = layer[i]!;
  if (bits !== 3 && bits !== 6 && bits !== 9 && bits !== 12) return false;
  for (const d of DIRS) if (bits & d.bit && layer[i + d.dx + d.dy * width] === 15 - bits) return true;
  return false;
}

/** How far a vehicle drives to get through a tile, in tiles. */
export function tileLength(layer: Uint8Array, width: number, i: number): number {
  return isDiagonal(layer, width, i) ? DIAGONAL_LENGTH : 1;
}
