/**
 * Overhead wires (GDD 5.1): electric locomotives only run on track that has
 * them. `world.wires` holds a mark for every piece of track, with tunnels,
 * bridges and second diagonal tracks in the lower half like `world.rails`.
 */
import costs from '../data/costs.json' with { type: 'json' };
import { DIRS } from './constants.ts';
import { trackPath } from './signals.ts';
import { tilesOf } from './stations.ts';
import { LOCOS } from './trains.ts';
import { linkedTile } from './tunnels.ts';
import { twinOf } from './diagonal.ts';
import type { LocoId, Vehicle } from './types.ts';
import type { World } from './world.ts';

export const WIRE_PRICE = costs.wirePerTile;

const isDepot = (world: World, t: number): boolean => world.depotAt[t]! >= 0;

/** Track an electric locomotive cannot use (depots always have wires). */
export const noWires =
  (world: World) =>
  (t: number): boolean =>
    world.wires[t] === 0 && !isDepot(world, t);

/** All track joined to a tile, without the depots. */
export function joinedTrack(world: World, start: number): number[] {
  const seen = new Set([start]);
  for (const t of seen) {
    for (const d of DIRS) {
      const n = linkedTile(world.rails, world.map.width, world.size, t, d);
      if (n >= 0) seen.add(n);
    }
  }
  return [...seen].filter((t) => !isDepot(world, t));
}

export interface WirePlan {
  ok: boolean;
  reason?: string;
  /** Track that gets wires now. */
  tiles: number[];
  cost: number;
}

/**
 * Plans wires over the dragged track, or over everything joined to it when
 * it was no more than a tap (a finger is wider than the rails and slips a little).
 */
export function planWires(world: World, drag: readonly number[]): WirePlan {
  const no = (reason: string): WirePlan => ({ ok: false, reason, tiles: [], cost: 0 });
  const both = (i: number): number[] => [i, i + world.size].filter((t) => world.rails[t] !== 0 && !isDepot(world, t));
  let track = drag.flatMap(both);
  if (track.length === 0 && drag.length === 1) {
    const { width } = world.map;
    const x = drag[0]! % width;
    const beside = [-width, 1, width, -1].filter((d) => Math.abs(((drag[0]! + d + width) % width) - x) <= 1).map((d) => drag[0]! + d);
    track = beside.map(both).find((t) => t.length > 0) ?? [];
  }
  if (track.length === 0) return no('Tap a track to put wires over all of it, or drag along a part');
  // Two tracks side by side on a tile are two networks.
  const all = drag.length <= 2 ? [...new Set(track.flatMap((t) => joinedTrack(world, t)))] : [...new Set(track)];
  const tiles = all.filter((t) => world.wires[t] === 0);
  if (tiles.length === 0) return no('There are wires here already');
  return { ok: true, tiles, cost: tiles.length * WIRE_PRICE };
}

/** Whether an electric locomotive could run the whole route, from the depot on. */
export function routeWired(world: World, v: Pick<Vehicle, 'orders' | 'depotId'>): boolean {
  const off = noWires(world);
  const stops = v.orders.map((o) => world.stops.get(o.stopId)).filter((s) => s !== undefined).map((s) => tilesOf(s, 'rail'));
  if (stops.some((s) => s.length === 0 || s.some(off))) return false;
  const depot = world.depots.get(v.depotId);
  const way = (from: number, to: readonly number[]): boolean => trackPath(world, from, new Set(to), -1, off) !== null;
  if (depot && stops[0] && !way(depot.tile, stops[0])) return false;
  return stops.every((s, k) => stops.length < 2 || way(s[0]!, stops[(k + 1) % stops.length]!));
}

export const isElectric = (loco: LocoId): boolean => LOCOS[loco].electric === true;

/** An electric train whose route has a gap in the wires. */
export const lacksWires = (world: World, v: Vehicle): boolean => v.model === 'train' && isElectric(v.loco) && v.orders.length > 1 && !routeWired(world, v);

/** Takes wires away where there is no track any more, and hangs them over a second track laid beside a wired one. */
export function tidyWires(world: World): void {
  for (let i = 0; i < world.size; i++) {
    if (twinOf(world.rails, i) && world.wires[i] !== 0) world.wires[i + world.size] = 1;
  }
  for (let t = 0; t < world.wires.length; t++) if (world.wires[t] !== 0 && world.rails[t] === 0) world.wires[t] = 0;
}
