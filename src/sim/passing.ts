/**
 * Passing tracks (GDD 5.1 and 5.3). Where two pieces of track join the same
 * two junctions, a train that cannot get all the way through may wait on one
 * of them while others go by on the other. The player builds nothing but the
 * track: the game finds these places itself.
 *
 * So that a line never fills up, trains that go the same way may not take all
 * the tracks between two junctions: one is always left for those coming the
 * other way.
 */
import { DIRS, dirBetween } from './constants.ts';
import { tileLength } from './diagonal.ts';
import { findPathToAny } from './pathfinding.ts';
import type { RoadPlan } from './roads.ts';
import { MAX_WAGONS, trainLength } from './trains.ts';
import { linkedTile } from './tunnels.ts';
import type { World } from './world.ts';

/** Longer pieces of track than this are not looked at as places to wait. */
const MAX_SIDING = 64;
/** The shortest drag that gives a passing track a train can wait on. */
export const MIN_SIDING = 4;

/** The track tiles joined to a tile. Depots beside the track are left out: they are no way through. */
function links(world: World, i: number): number[] {
  const { width } = world.map;
  const out: number[] = [];
  for (const d of DIRS) {
    const n = linkedTile(world.rails, width, world.size, i, d);
    if (n >= 0 && !(world.depotAt[n]! >= 0)) out.push(n);
  }
  return out;
}

interface Branch {
  tiles: number[];
  /** The junction at the far end. */
  end: number;
}

/** Follows plain track from a junction to the next one; null if it holds a platform or ends. */
function follow(world: World, junction: number, first: number): Branch | null {
  const tiles: number[] = [];
  let [prev, cur] = [junction, first];
  while (tiles.length <= MAX_SIDING) {
    const next = links(world, cur);
    if (next.length > 2) return { tiles, end: cur };
    if (next.length < 2 || (cur < world.size && world.stopAt[cur]! >= 0 && world.roads[cur] === 0)) return null;
    tiles.push(cur);
    [prev, cur] = [cur, next[0] === prev ? next[1]! : next[0]!];
    if (cur === junction) return null;
  }
  return null;
}

/** The tracks that lead from a junction to the same next junction, each from here on. */
export interface Siding {
  junction: number;
  tracks: number[][];
}

/** All passing tracks on the map, once from each end. */
export function sidings(world: World): Siding[] {
  const out: Siding[] = [];
  for (let i = 0; i < world.size; i++) {
    const bits = world.rails[i]!;
    if (bits === 0 || (bits & (bits - 1)) === 0) continue;
    const exits = links(world, i);
    if (exits.length < 3) continue;
    const ends = new Map<number, number[][]>();
    for (const n of exits) {
      const b = follow(world, i, n);
      if (!b || b.tiles.length === 0 || stopIndex(world, b.tiles, 1) < 0) continue;
      ends.set(b.end, [...(ends.get(b.end) ?? []), b.tiles]);
    }
    for (const tracks of ends.values()) if (tracks.length > 1) out.push({ junction: i, tracks });
  }
  return out;
}

/** The passing tracks on a route: where it reaches them (index of the junction) and the tracks, the one ahead last. */
function sidingsOn(world: World, route: readonly number[], avoid: number): Array<{ at: number; tracks: Branch[] }> {
  const out: Array<{ at: number; tracks: Branch[] }> = [];
  for (let i = 0; i < route.length - 1; i++) {
    const exits = links(world, route[i]!);
    if (exits.length < 3) continue;
    const main = follow(world, route[i]!, route[i + 1]!);
    if (!main || route[i + 1 + main.tiles.length] !== main.end) continue;
    const came = i > 0 ? route[i - 1]! : avoid;
    const others = exits
      .filter((n) => n !== route[i + 1] && n !== came)
      .map((n) => follow(world, route[i]!, n))
      .filter((b): b is Branch => b !== null && b.end === main.end);
    if (others.length > 0) out.push({ at: i, tracks: [...others, main] });
  }
  return out;
}

/** Whether a route has a passing track with room for a train of this many wagons. */
export function hasSiding(world: World, route: readonly number[], avoid: number, wagons: number): boolean {
  return sidingsOn(world, route, avoid).some((s) => s.tracks.some((b) => stopIndex(world, b.tiles, trainLength(wagons)) >= 0));
}

/** The tile of a branch where the front of a train stops so that all of it is off the junctions, or -1. */
function stopIndex(world: World, tiles: readonly number[], length: number): number {
  const inTheWay = (t: number): boolean =>
    t < world.size && (world.roads[t] !== 0 || DIRS.some((d) => world.depotAt[linkedTile(world.rails, world.map.width, world.size, t, d)]! >= 0));
  const straight = (t: number): boolean => world.rails[t] === 5 || world.rails[t] === 10;
  const fits = (front: number, anywhere: boolean): boolean => {
    let need = length - 1;
    for (let k = front; k >= 0; k--) {
      if (!anywhere && inTheWay(tiles[k]!)) return false;
      if (k < front) need -= tileLength(world.rails, world.map.width, tiles[k]!);
      if (need <= 1e-6) return true;
    }
    return false;
  };
  // Keep level crossings and the way to a depot clear if there is room to, and
  // stop on straight track, before the bend that leads back to the main line.
  for (const anywhere of [false, true]) {
    for (const bend of [false, true]) {
      for (let e = tiles.length - 1; e >= 0; e--) if ((bend || straight(tiles[e]!)) && fits(e, anywhere)) return e;
    }
  }
  return -1;
}

/** A train that waits on a passing track: the tile of its front and the one behind it. */
export interface Waiting {
  front: number;
  before: number;
}

export function waitingTrains(world: World): Waiting[] {
  return world.vehicles
    .filter((o) => o.model === 'train' && o.holding && o.path.length >= 2)
    .map((o) => ({ front: o.path[o.path.length - 1]!, before: o.path[o.path.length - 2]! }));
}

/** Whether a train waits on this branch to leave it at the far end, like one coming from `from` would. */
function waitsSameWay(branch: Branch, from: number, waiting: readonly Waiting[]): boolean {
  return waiting.some(({ front, before }) => {
    const last = branch.tiles.indexOf(front);
    if (last < 0) return false;
    return before === from || (before !== branch.end && branch.tiles.indexOf(before) < last);
  });
}

/**
 * The way to the farthest passing track before the goal that a train may wait
 * on, or null. `route` is the way it would take if there were no other trains;
 * `accept` can turn a place down.
 */
export function pathToSiding(
  world: World,
  route: readonly number[],
  avoid: number,
  wagons: number,
  blocked: (tile: number) => boolean,
  waiting: readonly Waiting[],
  accept: (path: number[]) => boolean = () => true,
): number[] | null {
  const { width, height } = world.map;
  const length = trainLength(wagons);
  for (const { at: i, tracks: all } of sidingsOn(world, route, avoid).reverse()) {
    const from = route[i]!;
    // The straight track comes last, so waiting trains move over to the side.
    for (const b of all) {
      const stop = stopIndex(world, b.tiles, length);
      if (stop < 0 || b.tiles.some(blocked)) continue;
      if (all.every((o) => o === b || waitsSameWay(o, from, waiting))) continue;
      const direct = route.slice(0, i + 1);
      const lead = direct.slice(1).some(blocked)
        ? findPathToAny(world.rails, width, height, route[0]!, new Set([from]), avoid, blocked)
        : direct;
      if (!lead || lead.some((t) => t === b.end || b.tiles.includes(t))) continue;
      const path = [...lead, ...b.tiles.slice(0, stop + 1)];
      if (accept(path)) return path;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// The tool: a passing track along a straight line

export interface SidingPlan {
  ok: boolean;
  reason?: string;
  cost: number;
  /** The whole new track, switches included. */
  path: number[];
  plan?: RoadPlan;
  /** The longest train that can wait on it. */
  wagons: number;
}

/**
 * Plans a second track beside an existing one, from the first to the last tile
 * of the drag. It lies on the side the finger strays to, or else where it is
 * cheapest.
 */
export function planSiding(world: World, drag: readonly number[]): SidingPlan {
  const { width, height } = world.map;
  const no = (reason: string, path: number[] = []): SidingPlan => ({ ok: false, reason, cost: 0, path, wagons: 0 });
  const isTrack = (i: number): boolean => world.rails[i] !== 0;
  if (drag.length === 0 || !isTrack(drag[0]!)) return no('Start on the track that needs a passing track');
  const [a, b] = [drag[0]!, drag[drag.length - 1]!];
  const [x0, y0] = [a % width, Math.floor(a / width)];
  const [dx, dy] = [(b % width) - x0, Math.floor(b / width) - y0];
  const alongX = Math.abs(dx) >= Math.abs(dy);
  const [n, off] = alongX ? [Math.abs(dx) + 1, Math.sign(dy)] : [Math.abs(dy) + 1, Math.sign(dx)];
  if (n < MIN_SIDING) return no(`Drag at least ${MIN_SIDING} tiles along the track`);
  const step = alongX ? Math.sign(dx) : Math.sign(dy) * width;
  const main = Array.from({ length: n }, (_, k) => a + k * step);
  const bit = dirBetween(width, main[0]!, main[1]!);
  for (let k = 0; k < n; k++) {
    if (k > 0 && ((world.rails[main[k - 1]!]! & bit) === 0 || !links(world, main[k - 1]!).includes(main[k]!))) {
      return no('A passing track needs straight track all the way', main);
    }
    if (k > 0 && k < n - 1 && links(world, main[k]!).length > 2) return no('There is a junction on this piece of track', main);
    if (world.stopAt[main[k]!]! >= 0 && world.roads[main[k]!] === 0) return no('Not along a platform', main);
  }

  const sides = off !== 0 ? [off] : [1, -1];
  let best: SidingPlan | undefined;
  for (const side of sides) {
    const across = side * (alongX ? width : 1);
    const at = alongX ? y0 + side : x0 + side;
    if (at < 0 || at >= (alongX ? height : width)) continue;
    const beside = main.map((t) => t + across);
    const path = [main[0]!, ...beside, main[n - 1]!];
    let plan: SidingPlan;
    if (beside.some(isTrack)) plan = no('There is already track beside this one', path);
    else {
      const rail = world.planRail(path);
      // The corners of the new track are short, the straight track between the switches decides.
      const wagons = Math.min(MAX_WAGONS, (n - 2) * 2 - 1);
      plan = { ok: rail.ok, reason: rail.reason, cost: rail.cost, path, plan: rail, wagons };
    }
    if (!best || (plan.ok && (!best.ok || plan.cost < best.cost))) best = plan;
  }
  return best ?? no('Outside the map', main);
}
