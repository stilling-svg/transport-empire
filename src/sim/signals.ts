/**
 * Signals the player places (GDD 5.1 and 5.3). A signal stands beside straight
 * track and speaks to trains going one way, or both ways. It splits a line in
 * sections: a train goes up to a signal and waits there until the way to the
 * next place where it can wait is free. The switch or crossing behind it is
 * taken no sooner than that, and trains can follow each other.
 */
import costs from '../data/costs.json' with { type: 'json' };
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import { WaterKind } from '../mapgen/types.ts';
import { DIRS, dirBetween } from './constants.ts';
import { tileLength } from './diagonal.ts';
import { deckOf } from './flyover.ts';
import { findPathToAny } from './pathfinding.ts';
import { linkedTile } from './tunnels.ts';
import type { World } from './world.ts';

const T = vehicleData.trains;
export const SIGNAL_PRICE = costs.signal;
/** How far trains look along the track for where a section ends. */
const MAX_SECTION = 64;

const step = (world: World, i: number, bit: number): number =>
  linkedTile(world.rails, world.map.width, world.size, i, DIRS.find((d) => d.bit === bit)!);

/** How many ways track leads away from a tile. */
export const exits = (world: World, i: number): number => DIRS.filter((d) => linkedTile(world.rails, world.map.width, world.size, i, d) >= 0).length;

/** Why no signal can stand on a tile, or null. */
export function signalProblem(world: World, i: number): string | null {
  if (i < 0 || i >= world.size || world.rails[i] === 0) return 'Signals stand beside track';
  if (world.depotAt[i]! >= 0) return 'Not at a depot';
  if (world.stopAt[i]! >= 0) return 'Not at a platform – place it on the track after the station';
  if (world.roads[i] !== 0) return 'Not on a level crossing';
  if (world.map.water[i] !== WaterKind.None) return 'Not on a bridge';
  if (deckOf(world, i) !== 0) return 'Not below a bridge';
  if (world.portal[i] !== 0) return 'Not in a tunnel entrance';
  if (world.rails[i] !== 5 && world.rails[i] !== 10) return 'Signals stand beside straight track, not at a switch, bend or diagonal';
  return null;
}

/** Tiles from a signal to the first switch, crossing or end of the line that way. */
function toJunction(world: World, i: number, bit: number): number {
  let [cur, dir] = [i, bit];
  for (let n = 1; n <= MAX_SECTION; n++) {
    const next = step(world, cur, dir);
    if (next < 0 || exits(world, next) > 2) return next < 0 ? MAX_SECTION + 1 : n;
    const back = dirBetween(world.map.width, world.surface(next), world.surface(cur));
    dir = DIRS.find((d) => d.bit !== back && linkedTile(world.rails, world.map.width, world.size, next, d) >= 0)?.bit ?? 0;
    if (dir === 0) return MAX_SECTION + 1;
    cur = next;
  }
  return MAX_SECTION + 1;
}

/** What a tap on a tile makes of its signal: first towards the nearest switch, then the other way, then both. */
export function nextSetting(world: World, i: number): number {
  const [a, b] = world.rails[i] === 5 ? [1, 4] : [2, 8];
  const first = toJunction(world, i, a) <= toJunction(world, i, b) ? a : b;
  const now = world.signals[i]!;
  return now === first ? a + b - first : now !== 0 && now !== a + b ? a + b : first;
}

/** Whether a train that goes from tile `a` to `b` has a signal on `a`. */
export function hasSignal(world: World, a: number, b: number): boolean {
  return a < world.size && world.signals[a] !== 0 && (world.signals[a]! & world.dirBetween(a, b)) !== 0;
}

/** Whether the train's front stands at a signal that faces it. */
export function atSignal(world: World, tile: number, behind: number): boolean {
  if (tile >= world.size || behind < 0 || world.signals[tile] === 0) return false;
  return (world.signals[tile]! & world.dirBetween(behind, tile)) !== 0;
}

/** Whether the player has placed any signals at all. */
export const anySignals = (world: World): boolean => world.signals.some((s) => s !== 0);

/**
 * The way for a train. Where all signals on a track face the other way, it is
 * the other trains' track: a train takes it only if the way round is much longer.
 */
export function trackPath(
  world: World,
  start: number,
  goals: ReadonlySet<number>,
  avoidFirst = -1,
  blocked?: (tile: number) => boolean,
): number[] | null {
  const { width, height } = world.map;
  const { signals, size } = world;
  const wrong = (tile: number, bit: number): number => (tile < size && signals[tile] !== 0 && (signals[tile]! & bit) === 0 ? T.wrongWayDetour : 0);
  return findPathToAny(world.rails, width, height, start, goals, avoidFirst, blocked, wrong);
}

/** How many signals on a path face only the other way. */
export function wrongWays(world: World, path: readonly number[]): number {
  let n = 0;
  for (let k = 1; k < path.length; k++) {
    const t = path[k]!;
    if (t < world.size && world.signals[t] !== 0 && (world.signals[t]! & world.dirBetween(path[k - 1]!, t)) === 0) n++;
  }
  return n;
}

/**
 * The signals on a path where a train of `length` tiles can wait: all of it
 * stands on plain track, clear of switches, crossings, roads and platforms.
 * `body` is where the train is now, from the tile behind the front of the path
 * on. Returns indices in the path, nearest first.
 */
export function signalStops(world: World, path: readonly number[], body: readonly number[], length: number): number[] {
  const out: number[] = [];
  const clear = (t: number): boolean =>
    exits(world, t) <= 2 && (t >= world.size || (world.stopAt[t]! < 0 && world.roads[t] === 0 && !(world.depotAt[t]! >= 0)));
  for (let k = 1; k + 1 < path.length; k++) {
    if (!hasSignal(world, path[k]!, path[k + 1]!)) continue;
    let need = length - 1;
    let ok = clear(path[k]!);
    for (let j = 1; ok && need > 1e-6; j++) {
      const t = j <= k ? path[k - j] : body[j - k - 1];
      ok = t !== undefined && clear(t);
      if (ok) need -= tileLength(world.rails, world.map.width, t!);
    }
    if (ok) out.push(k);
  }
  return out;
}

/** The most wagons a train can have that waits at this signal, for trains going `bit`; 0 if there is no room. */
export function roomAt(world: World, i: number, bit: number): number {
  let back = DIRS.find((d) => d.bit === bit)!.opposite as number;
  const tiles = [i];
  let length = 1;
  while (length < T.maxStationLength) {
    const cur = tiles[tiles.length - 1]!;
    const next = step(world, cur, back);
    if (next < 0 || exits(world, next) > 2 || (next < world.size && (world.stopAt[next]! >= 0 || world.roads[next] !== 0 || world.depotAt[next]! >= 0))) break;
    tiles.push(next);
    length += tileLength(world.rails, world.map.width, next);
    const came = dirBetween(world.map.width, world.surface(next), world.surface(cur));
    back = DIRS.find((d) => d.bit !== came && linkedTile(world.rails, world.map.width, world.size, next, d) >= 0)?.bit ?? 0;
    if (back === 0) break;
  }
  return Math.max(0, Math.floor(length + 1e-6) * T.carsPerTile - 1);
}

/** The track a signal guards for trains going `bit`: up to the next switch or the next signal that faces them. */
export function section(world: World, i: number, bit: number): number[] {
  const out: number[] = [];
  let [cur, dir] = [i, bit];
  while (out.length < MAX_SECTION) {
    const next = step(world, cur, dir);
    if (next < 0) break;
    out.push(next);
    if (exits(world, next) !== 2) break;
    const back = dirBetween(world.map.width, world.surface(next), world.surface(cur));
    dir = DIRS.find((d) => d.bit !== back && linkedTile(world.rails, world.map.width, world.size, next, d) >= 0)!.bit;
    if (next < world.size && (world.signals[next]! & dir) !== 0) break;
    cur = next;
  }
  return out;
}

/** Whether a placed signal shows green to trains going `bit`. */
export function signalGreen(world: World, i: number, bit: number, ahead: readonly number[] = section(world, i, bit)): boolean {
  const out = ahead[0];
  if (out === undefined) return false;
  for (const t of ahead) {
    const id = world.railReserved[t]!;
    if (id < 0) continue;
    const v = world.vehicles.find((x) => x.id === id);
    if (!v) continue;
    // Set for the train that comes up to it, until that has gone by.
    const k = v.path.indexOf(out, v.pathIndex + 1);
    return k > 0 && v.path[k - 1] === i;
  }
  // Free this far, but a train that waits here still has something in its way.
  return !world.vehicles.some((v) => {
    if (v.model !== 'train' || v.tile !== i || !v.holding || v.state !== 'lost') return false;
    const behind = v.trail[0] ?? v.behind ?? -1;
    return behind >= 0 && world.dirBetween(behind, i) === bit;
  });
}
