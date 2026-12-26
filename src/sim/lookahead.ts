/**
 * Looking ahead on single track (GDD 5.3). On a line with passing tracks a
 * train could move to a free place and lock everybody in, itself included.
 * Before it sets off, the game plays the next moves through in its head: can
 * every train on the line still reach the next place on its route? If not, it
 * stays where it is until something has changed.
 */
import { tileLength } from './diagonal.ts';
import { pathToSiding, type Waiting } from './passing.ts';
import { findPathToAny } from './pathfinding.ts';
import { tilesOf } from './stations.ts';
import { openPlatforms, toPlatformEnd, trainLength } from './trains.ts';
import { linkedTile } from './tunnels.ts';
import { DIRS } from './constants.ts';
import type { Vehicle } from './types.ts';
import type { World } from './world.ts';

/** With more trains than this on one network the look ahead would take too long. */
const MAX_TRAINS = 16;
/** How many moves are looked up at most. */
const MAX_LOOKUPS = 100;

/** A train at rest: its tiles from the front, and the platforms it goes to next. */
interface Parked {
  id: number;
  wagons: number;
  tiles: number[];
  /** The stops of its route, from the next one on. */
  stops: number[];
  /** Goes into its depot next and is off the track then. */
  depot: number;
  holding: boolean;
  /** How many stops it has reached in the thought experiment. */
  moves: number;
}

/** The tiles a train covers when its front has reached the first of `tiles`. */
export function covered(world: World, tiles: readonly number[], wagons: number): number[] {
  let need = trainLength(wagons) - 1;
  const out = [tiles[0]!];
  for (let k = 1; k < tiles.length && need > 1e-6; k++) {
    out.push(tiles[k]!);
    need -= tileLength(world.rails, world.map.width, tiles[k]!);
  }
  return out;
}

/** Where a train will be at rest and where it goes from there; null if it is off the track by then. */
function parked(world: World, v: Vehicle): Parked | null {
  const underway = v.state === 'driving';
  if (underway && v.goingToDepot && !v.holding) return null;
  if (world.depotAt[v.tile]! >= 0 && v.trail.length === 0 && !underway) return null;
  const line = underway ? [...v.path.slice(v.pathIndex).reverse(), ...v.trail] : [v.tile, ...v.trail];
  // A train that loads, or is about to arrive, goes on to the next stop.
  const arrived = v.state === 'loading' || (underway && !v.holding);
  const first = v.orderIndex + (arrived ? 1 : 0);
  return {
    id: v.id,
    wagons: v.wagons,
    tiles: covered(world, line, v.wagons),
    stops: v.orders.length >= 2 ? v.orders.map((_, k) => v.orders[(first + k) % v.orders.length]!.stopId) : [],
    depot: v.goingToDepot ? (world.depots.get(v.depotId)?.tile ?? -1) : -1,
    holding: v.holding === true,
    moves: 0,
  };
}

/** Everything joined by track to a tile. */
function network(world: World, start: number): Set<number> {
  const seen = new Set([start]);
  for (const t of seen) {
    for (const d of DIRS) {
      const n = linkedTile(world.rails, world.map.width, world.size, t, d);
      if (n >= 0) seen.add(n);
    }
  }
  return seen;
}

/** What one train could do next: go to its goal, or else wait on a passing track. */
function nextMove(world: World, trains: readonly Parked[], p: Parked): Parked | null {
  const { width, height } = world.map;
  const on = new Set<number>();
  for (const o of trains) if (o !== p) for (const t of o.tiles) on.add(t);
  const blocked = (t: number): boolean => on.has(t);
  if (p.depot < 0 && p.stops.length === 0) return null;
  const toDepot = p.depot >= 0;
  const all = new Set(toDepot ? [p.depot] : tilesOf(world.stops.get(p.stops[0]!)!, 'rail'));
  const [front, tail] = [p.tiles[0]!, p.tiles[p.tiles.length - 1]!];
  const [ahead, behind] = [p.tiles[1] ?? -1, p.tiles[p.tiles.length - 2] ?? -1];
  const shorter = (goals: Set<number>, taken?: (t: number) => boolean) => {
    const a = findPathToAny(world.rails, width, height, front, goals, ahead, taken);
    const b = p.tiles.length > 1 ? findPathToAny(world.rails, width, height, tail, goals, behind, taken) : null;
    if (b && (!a || b.length + 1 < a.length)) return { path: b, back: true, avoid: behind };
    return a && { path: a, back: false, avoid: ahead };
  };
  const at = (path: readonly number[], back: boolean): number[] =>
    covered(world, [...path.slice(1).reverse(), ...(back ? [...p.tiles].reverse() : p.tiles)], p.wagons);
  const way = shorter(toDepot ? all : openPlatforms(world, all, blocked), blocked);
  if (way) {
    if (toDepot) return { ...p, tiles: [], depot: -1, stops: [], holding: false, moves: p.moves + 1 };
    const path = toPlatformEnd(world, way.path, p.stops[0]!, blocked);
    return { ...p, tiles: at(path, way.back), stops: [...p.stops.slice(1), p.stops[0]!], holding: false, moves: p.moves + 1 };
  }
  const ideal = shorter(all);
  if (!ideal) return null;
  const waiting = trains.filter((o) => o !== p && o.holding).map((o): Waiting => ({ front: o.tiles[0]!, before: o.tiles[1] ?? -1 }));
  const path = pathToSiding(world, ideal.path, ideal.avoid, p.wagons, blocked, waiting);
  return path && { ...p, tiles: at(path, ideal.back), holding: true };
}

/** Whether there is an order of moves in which every train gets to its next stop. */
function allGetOn(world: World, start: Parked[]): boolean {
  const seen = new Set<string>();
  let budget = MAX_LOOKUPS;
  const go = (trains: Parked[]): boolean => {
    if (trains.every((p) => p.moves > 0 || (p.stops.length === 0 && p.depot < 0))) return true;
    const key = trains.map((p) => `${p.tiles[0] ?? 'x'}${p.holding ? 'h' : ''}${p.moves}`).join();
    // Not shown to be locked, so it counts as open.
    if (budget <= 0) return true;
    if (seen.has(key)) return false;
    budget -= trains.length;
    seen.add(key);
    const next = trains.map((p, k) => ({ k, to: p.moves < 2 ? nextMove(world, trains, p) : null })).filter((m) => m.to !== null);
    // Trains that have not moved yet first, and those that get all the way before those that only step aside.
    const rank = (m: (typeof next)[number]): number => (trains[m.k]!.moves > 0 ? 2 : 0) + (m.to!.moves > trains[m.k]!.moves ? 0 : 1);
    next.sort((a, b) => rank(a) - rank(b) || a.k - b.k);
    return next.some((m) => go(trains.map((p, k) => (k === m.k ? m.to! : p))));
  };
  return go(start);
}

/** The trains on the same network as `v`, and `v` itself, now or at rest on `line`; null if there are too many. */
function trainsWith(world: World, v: Vehicle, line: readonly number[] | null, holding: boolean): Parked[] | null {
  const net = network(world, v.tile);
  const others = world.vehicles.filter((o) => o.model === 'train' && o !== v && net.has(o.tile));
  if (others.length >= MAX_TRAINS) return null;
  const out = others.map((o) => parked(world, o)).filter((p): p is Parked => p !== null);
  if (line && v.goingToDepot && !holding) return out;
  const now = line
    ? parked(world, { ...v, state: 'driving', holding, tile: line[0]!, path: [line[0]!], pathIndex: 0, trail: line.slice(1) })
    : parked(world, v);
  return now ? [...out, now] : out;
}

/**
 * Whether train `v` may go to the end of `line` (its tiles from the new front
 * back) without locking the line. If it is locked already, any move is worth a
 * try.
 */
export function keepsLineOpen(world: World, v: Vehicle, line: readonly number[], holding: boolean): boolean {
  const after = trainsWith(world, v, line, holding);
  return !after || after.length < 2 || allGetOn(world, after) || !allGetOn(world, trainsWith(world, v, null, false)!);
}

/** Whether the trains on this network have locked each other in. */
export function isLocked(world: World, v: Vehicle): boolean {
  const now = trainsWith(world, v, null, false);
  return now !== null && now.length > 1 && !allGetOn(world, now);
}

/** Whether a locked line opens up again if `v` moves to the end of `line` and waits there. */
export function opensLine(world: World, v: Vehicle, line: readonly number[]): boolean {
  const after = trainsWith(world, v, line, true);
  return after !== null && allGetOn(world, after);
}
