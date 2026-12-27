/** Where on the map each vehicle and train car is, following bends smoothly. */
import { DIRS } from '../sim/constants.ts';
import { DIAGONAL_LENGTH, allSides, diagonalOf, isBend, tileLength } from '../sim/diagonal.ts';
import { sidesUp } from './slopes.ts';
import { crossingAt } from './trackCrossings.ts';
import { above, linkedTile } from '../sim/tunnels.ts';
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
  /** The tile it is on; numbers past the end of the map are underground (see sim/tunnels.ts). */
  tile: number;
}

/** What the road or track looks like: which way it goes on every tile, and the heights. */
export interface Way {
  layer: Uint8Array;
  width: number;
  heights: Uint8Array;
  /** Heights of the tunnels below the tiles, and of the railway bridges above them. */
  tunnelHeight?: Uint8Array;
  /** Tiles that cannot be tilted: they climb between their middle and the edge. */
  flat?: (i: number) => boolean;
  /** Track: lines may cross each other (see trackCrossings.ts). */
  crosses?: boolean;
  /** How the track was drawn (see sim/strokes.ts). */
  strokes?: Uint16Array;
}

/** Tile centres from the tile ahead of the vehicle backwards, and where it is on that chain. */
export function chainOf(v: Vehicle, way: Way): { chain: number[]; nose: number } {
  const a = v.path[v.pathIndex] ?? v.tile;
  const behind =
    v.model === 'train'
      ? [...v.trail, ...(v.behind !== undefined && v.behind >= 0 ? [v.behind] : [])]
      : v.path.slice(Math.max(0, v.pathIndex - 2), v.pathIndex).reverse();
  const chain = [a, ...behind];
  if (v.state !== 'driving') return { chain, nose: bendAhead(v, chain, way) ? 1 : 0 };
  const b = v.path[v.pathIndex + 1];
  if (b === undefined) return { chain, nose: 0 };
  chain.unshift(b);
  const next = v.path[v.pathIndex + 2];
  if (next === undefined) return { chain, nose: (bendAhead(v, chain, way) ? 2 : 1) - v.progress };
  chain.unshift(next);
  return { chain, nose: 2 - v.progress };
}

/**
 * A train that waits on a passing track goes on along it, so its front follows
 * the bend it stands in: puts the tile ahead on the chain if there is just one.
 */
function bendAhead(v: Vehicle, chain: number[], way: Way): boolean {
  if (v.model !== 'train' || !v.holding) return false;
  const ahead = DIRS.map((d) => linkedTile(way.layer, way.width, way.heights.length, chain[0]!, d)).filter((n) => n >= 0 && n !== chain[1]);
  if (chain.length < 2 || ahead.length !== 1) return false;
  chain.unshift(ahead[0]!);
  return true;
}

/**
 * The point `dist` tiles back along a chain of tile centres; corners are quarter
 * circles and diagonals are straight. The chain may be left by up to half a tile
 * (straight on) at either end.
 */
export function pointOnChain(chain: readonly number[], dist: number, way: Way): Place {
  const { layer, width, heights } = way;
  const size = heights.length;
  const xy = (i: number): [number, number] => [(i % width) + 0.5, Math.floor(above(size, i) / width) + 0.5];
  /** The second of two tracks on a tile counts as a tile above ground. */
  const ground = (i: number): number => (i >= size && isBend(layer[i]!) ? i - size : i);
  const heightOf = (i: number): number => (ground(i) < size ? heights[ground(i)]! : (way.tunnelHeight?.[i - size] ?? 0));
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
  let e = to(front);
  let b = to(back);
  const other = s >= 0 ? front : back;
  const h = heightOf(here) + climb();

  /** How far above the level of the tile: ramps lie on the lower of two tiles. */
  function climb(): number {
    const at = ground(here);
    // In a tunnel and on a bridge it is level.
    if (at >= size && layer[here] !== 0) return 0;
    if (layer[here] === 0) return other === undefined ? 0 : (heightOf(other) - heightOf(here)) * Math.abs(s);
    const up = sidesUp(layer, heights, width, at, way.tunnelHeight);
    if (up === 0) return 0;
    const isUp = (i: number | undefined): boolean => i !== undefined && i !== here && heightOf(i) > heights[at]!;
    const bits = allSides(layer, at);
    const sides = DIRS.filter((q) => bits & q.bit).length;
    if (sides > 2 || (up & (up - 1)) !== 0 || way.flat?.(at)) return isUp(other) ? 2 * Math.abs(s) : 0;
    // An even slope across the tile; vehicles that turn round on it come back the same way.
    if (front !== undefined && front === back) return 0.5 + (isUp(front) ? Math.abs(s) : -Math.abs(s));
    return isUp(front) ? 0.5 + s : isUp(back) ? 0.5 - s : 0;
  }
  const line = diagonalThrough(way, here, sideOf(way, front, here) | sideOf(way, back, here));
  const onLine = (p: [number, number] | null): boolean => p === null || DIRS.some((q) => (line & q.bit) !== 0 && q.dx === p[0] && q.dy === p[1]);
  // Turning off to a depot beside the diagonal is an ordinary bend.
  if (line !== 0 && onLine(e) && onLine(b)) {
    // Straight from the middle of one edge to the middle of the other.
    const ends = DIRS.filter((q) => line & q.bit).map((q): [number, number] => [q.dx, q.dy]);
    const besides = (p: [number, number]): [number, number] => ends.find((q) => q[0] !== p[0] || q[1] !== p[1])!;
    e ??= b ? besides(b) : ends[0]!;
    b = besides(e);
    const t = s + 0.5;
    return {
      x: x + (b[0] * (1 - t) + e[0] * t) / 2,
      y: y + (b[1] * (1 - t) + e[1] * t) / 2,
      h,
      dx: (e[0] - b[0]) * Math.SQRT1_2,
      dy: (e[1] - b[1]) * Math.SQRT1_2,
      tile: ground(here),
    };
  }
  if (e && b && e[0] * b[0] + e[1] * b[1] === 0) {
    const phi = ((s + 0.5) * Math.PI) / 2;
    const [c, n] = [Math.cos(phi) / 2, Math.sin(phi) / 2];
    return {
      x: x + (e[0] + b[0]) / 2 - e[0] * c - b[0] * n,
      y: y + (e[1] + b[1]) / 2 - e[1] * c - b[1] * n,
      h,
      dx: e[0] * n * 2 - b[0] * c * 2,
      dy: e[1] * n * 2 - b[1] * c * 2,
      tile: ground(here),
    };
  }
  const dir = s >= 0 ? (e ?? (b && [-b[0], -b[1]])) : ((b && [-b[0], -b[1]]) ?? e);
  const [dx, dy] = dir ?? [1, 0];
  return { x: x + dx! * s, y: y + dy! * s, h, dx: dx!, dy: dy!, tile: ground(here) };
}

/** The side of tile `b` that its neighbour `a` is on, as a direction bit. */
function sideOf(way: Way, a: number | undefined, b: number): number {
  if (a === undefined || a === b) return 0;
  const step = above(way.heights.length, a) - above(way.heights.length, b);
  return DIRS.find((q) => q.dx + q.dy * way.width === step)?.bit ?? 0;
}

/** The diagonal line that something going through `sides` of a tile follows, or 0. */
function diagonalThrough(way: Way, i: number, sides: number): number {
  const lines = way.crosses && i < way.heights.length ? crossingAt(way.layer, way.width, i, way.strokes) : null;
  if (!lines) return diagonalOf(way.layer, way.width, i);
  const line = lines.find((p) => p !== 5 && p !== 10 && (p & sides) === sides);
  // Between several diagonals on one tile, a turn is one more of them.
  const many = way.layer[i] === 15 && lines.some((p) => p !== 5 && p !== 10);
  return line ?? (many && isBend(sides) ? sides : 0);
}

/** How long the way along the chain is on its tile `k`, in tiles. */
function lengthAt(chain: readonly number[], k: number, way: Way): number {
  const i = chain[k]!;
  if (!way.crosses || i >= way.heights.length || !crossingAt(way.layer, way.width, i, way.strokes)) return tileLength(way.layer, way.width, i);
  return diagonalThrough(way, i, sideOf(way, chain[k - 1], i) | sideOf(way, chain[k + 1], i)) ? DIAGONAL_LENGTH : 1;
}

/** Moves `tiles` back along the chain (forwards when negative); diagonal tiles are shorter than others. */
function walk(chain: readonly number[], from: number, tiles: number, way: Way): number {
  const dir = Math.sign(tiles);
  let left = Math.abs(tiles);
  let at = from;
  while (left > 1e-9) {
    const k = dir > 0 ? Math.floor(at + 0.5 + 1e-9) : Math.ceil(at - 0.5 - 1e-9);
    const tile = chain[k];
    if (tile === undefined) return at + dir * left;
    const length = lengthAt(chain, k, way);
    const room = Math.abs(k + dir * 0.5 - at) * length;
    if (left <= room) return at + (dir * left) / length;
    left -= room;
    at = k + dir * 0.5;
  }
  return at;
}

/** The middle of a vehicle; for a train this stays put when it turns round at a station. */
export function middleOf(v: Vehicle, way: Way): Place {
  return carPlace(v, v.model === 'train' ? v.wagons / 2 : 0, way);
}

/** How far in front of and behind its middle a car's height is measured to see how it tilts, in tiles. */
const REACH = 0.2;
/** The ending of the picture of something at `p`, `dist` back along a chain: going up or down a ramp, or level. */
export function tiltAt(chain: readonly number[], dist: number, way: Way, p: Place): '' | '.u' | '.d' {
  // Only on ramps is anything above the level of its tile.
  if (p.tile >= way.heights.length || p.h === way.heights[p.tile]) return '';
  const rise = (pointOnChain(chain, dist - REACH, way).h - pointOnChain(chain, dist + REACH, way).h) / (2 * REACH);
  return rise > 0.35 ? '.u' : rise < -0.35 ? '.d' : '';
}

/** Where car `k` of a vehicle is (0 = the vehicle or locomotive itself). */
export function carPlace(v: Vehicle, k: number, way: Way): Place & { tilt: '' | '.u' | '.d' } {
  const { chain, nose } = chainOf(v, way);
  // A train fills its tiles from edge to edge, so with an even number of cars
  // the locomotive is a quarter tile ahead of the tile centre.
  const lead = v.model === 'train' && v.wagons % 2 === 1 ? CAR_SPACING / 2 : 0;
  const dist = walk(chain, nose, k * CAR_SPACING - lead, way);
  const p = pointOnChain(chain, dist, way);
  return { ...p, tilt: tiltAt(chain, dist, way, p) };
}
