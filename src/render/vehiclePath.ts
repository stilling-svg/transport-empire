/** Where on the map each vehicle and train car is, following bends smoothly. */
import type { Vehicle } from '../sim/types.ts';

/** Distance between two cars of a train, in tiles (two cars per tile). */
export const CAR_SPACING = 0.5;

/** A place on the map in tile units, its height, and the direction of travel. */
export interface Place {
  x: number;
  y: number;
  h: number;
  dx: number;
  dy: number;
}

/** Tile centres from the tile ahead of the vehicle backwards, and where its nose is on that chain. */
export function chainOf(v: Vehicle): { chain: number[]; nose: number } {
  const a = v.path[v.pathIndex] ?? v.tile;
  const train = v.model === 'train';
  const behind = train ? [...v.trail, ...(v.behind !== undefined && v.behind >= 0 ? [v.behind] : [])] : v.path.slice(Math.max(0, v.pathIndex - 2), v.pathIndex).reverse();
  const chain = [a, ...behind];
  // A train fills its tiles from edge to edge, so with an even number of cars
  // the locomotive stands a quarter tile ahead of the tile centre.
  const lead = train && v.wagons % 2 === 1 ? CAR_SPACING / 2 : 0;
  if (v.state !== 'driving') return { chain, nose: -lead };
  const b = v.path[v.pathIndex + 1];
  if (b === undefined) return { chain, nose: -lead };
  chain.unshift(b);
  const next = v.path[v.pathIndex + 2];
  if (next === undefined) return { chain, nose: 1 - v.progress - lead };
  chain.unshift(next);
  return { chain, nose: 2 - v.progress - lead };
}

/**
 * The point `dist` tiles back along a chain of tile centres; corners are quarter
 * circles. The chain may be left by up to half a tile (straight on) at either end.
 */
export function pointOnChain(chain: readonly number[], dist: number, width: number, heights: Uint8Array): Place {
  const xy = (i: number): [number, number] => [(i % width) + 0.5, Math.floor(i / width) + 0.5];
  const last = chain.length - 1;
  const d = Math.max(-0.49, Math.min(last + 0.49, dist));
  const k = Math.max(0, Math.min(last, Math.round(d)));
  const here = chain[k]!;
  const front = chain[k - 1];
  const back = chain[k + 1];
  const [x, y] = xy(here);
  /** -0.5 at the edge towards the tile behind, 0.5 at the one ahead. */
  const s = k - d;
  const to = (i: number | undefined): [number, number] | null => (i === undefined || i === here ? null : [xy(i)[0] - x, xy(i)[1] - y]);
  const e = to(front);
  const b = to(back);
  const other = s >= 0 ? front : back;
  const h = heights[here]! + (other === undefined ? 0 : (heights[other]! - heights[here]!) * Math.abs(s));
  if (e && b && e[0] * b[0] + e[1] * b[1] === 0) {
    const phi = ((s + 0.5) * Math.PI) / 2;
    const [c, n] = [Math.cos(phi) / 2, Math.sin(phi) / 2];
    return {
      x: x + (e[0] + b[0]) / 2 - e[0] * c - b[0] * n,
      y: y + (e[1] + b[1]) / 2 - e[1] * c - b[1] * n,
      h,
      dx: e[0] * n * 2 - b[0] * c * 2,
      dy: e[1] * n * 2 - b[1] * c * 2,
    };
  }
  const dir = s >= 0 ? (e ?? (b && [-b[0], -b[1]])) : ((b && [-b[0], -b[1]]) ?? e);
  const [dx, dy] = dir ?? [1, 0];
  return { x: x + dx! * s, y: y + dy! * s, h, dx: dx!, dy: dy! };
}

/** Where car `k` of a vehicle is (0 = the vehicle or locomotive itself). */
export function carPlace(v: Vehicle, k: number, width: number, heights: Uint8Array): Place {
  const { chain, nose } = chainOf(v);
  return pointOnChain(chain, nose + k * CAR_SPACING, width, heights);
}
