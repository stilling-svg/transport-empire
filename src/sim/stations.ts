/**
 * Stops and stations (GDD 5.1). A stop is one or more tiles, each a bus stop, a
 * loading bay or a platform. Stops built side by side become one station: they
 * share the waiting cargo, and the station reaches everything its parts reach.
 */
import costs from '../data/costs.json' with { type: 'json' };
import economy from '../data/economy.json' with { type: 'json' };
import { isPlane, isShip } from './shipModels.ts';
import { quayAt } from './water.ts';
import { redirect } from './travel.ts';
import type { GameMap } from '../mapgen/types.ts';
import { cargoInfo, type CargoId, type StopKind } from './cargo.ts';
import { computeCatchment } from './economy.ts';
import { DIRS } from './constants.ts';
import type { Order, Stop, Vehicle } from './types.ts';
import type { World } from './world.ts';

/** The most tiles a station can grow to by joining stops. */
export const MAX_STATION_TILES = economy.maxStationTiles;

export const hasKind = (stop: Stop | undefined, kind: StopKind): boolean => stop !== undefined && stop.kinds.includes(kind);

/** The station's tiles of one kind. */
export const tilesOf = (stop: Stop, kind: StopKind): number[] => stop.tiles.filter((_, k) => stop.kinds[k] === kind);

export const kindAt = (stop: Stop, tile: number): StopKind | undefined => stop.kinds[stop.tiles.indexOf(tile)];

/** Platforms and harbours take all cargo and reach further than road stops. */
export const isWide = (kind: StopKind): boolean => kind === 'rail' || kind === 'dock';

/** How far a part of a stop reaches, in tiles. */
export const reachOf = (kind: StopKind): number => (kind === 'air' ? economy.airportCatchmentRadius : isWide(kind) ? economy.stationCatchmentRadius : economy.catchmentRadius);

/** Price of one tile of a stop; an airport is paid for as a whole. */
export const priceOf = (kind: StopKind): number => (kind === 'air' ? 0 : kind === 'dock' ? costs.harbour : kind === 'rail' ? costs.stationPerTile : kind === 'bus' ? costs.busStop : costs.truckStop);

/** Whether some part of the stop handles a cargo: road stops by type, platforms and harbours everything, airports passengers and mail. */
export function handles(stop: Stop, cargo: CargoId): boolean {
  return stop.kinds.some((k) => isWide(k) || cargoInfo(cargo).stop === k || (k === 'air' && cargoInfo(cargo).stop === 'bus'));
}

/** Industries and towns in reach of any part of a stop: road stops reach 3 tiles, platforms and harbours 4, airports 6. */
export function stopCatchment(map: GameMap, stop: Pick<Stop, 'tiles' | 'kinds'>): { industries: number[]; towns: number[] } {
  const parts = [...new Set(stop.kinds.map(reachOf))].map((r) => ({ air: r === economy.airportCatchmentRadius, ...computeCatchment(map, stop.tiles.filter((_, k) => reachOf(stop.kinds[k]!) === r), r) }));
  const all = (lists: number[][]): number[] => [...new Set(lists.flat())].sort((x, y) => x - y);
  // Planes carry no freight, so an airport does not reach industries.
  return { industries: all(parts.filter((p) => !p.air).map((p) => p.industries)), towns: all(parts.map((p) => p.towns)) };
}

/** Stations with a tile right next to one of these tiles, without those the tiles belong to. */
export function touching(world: World, tiles: readonly number[]): Stop[] {
  const { width, height } = world.map;
  const own = new Set(tiles.map((t) => world.stopAt[t]!));
  const out = new Set<Stop>();
  for (const i of tiles) {
    const x = i % width;
    const y = (i - x) / width;
    for (const d of DIRS) {
      const [nx, ny] = [x + d.dx, y + d.dy];
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const id = world.stopAt[ny * width + nx]!;
      const stop = own.has(id) ? undefined : world.stops.get(id);
      // Every stop of a rival stands alone, so that each belongs to one line.
      if (stop && !stop.owner && world.actor === 0) out.add(stop);
    }
  }
  return [...out].sort(byRank);
}

/** The station that keeps its name comes first: one with platforms, then the biggest, then the oldest. */
function byRank(a: Stop, b: Stop): number {
  return Number(hasKind(b, 'rail')) - Number(hasKind(a, 'rail')) || b.tiles.length - a.tiles.length || a.id - b.id;
}

/** Of these stations, those that `size` tiles can join without the whole getting too big. */
export function fitting(stops: readonly Stop[], size: number): Stop[] {
  let total = size;
  return stops.filter((s) => {
    if (total + s.tiles.length > MAX_STATION_TILES) return false;
    total += s.tiles.length;
    return true;
  });
}

/** The stations that would join this one now, directly or through each other. */
export function joinable(world: World, stop: Stop): Stop[] {
  const group = [stop];
  for (;;) {
    const size = group.reduce((n, s) => n + s.tiles.length, 0);
    const next = fitting(touching(world, group.flatMap((s) => s.tiles)).filter((s) => !group.includes(s)), size);
    if (next.length === 0) return group.slice(1);
    group.push(...next);
  }
}

/** Orders after stations became one: the same station twice in a row counts once. */
function mergedOrders(orders: readonly Order[], ids: ReadonlySet<number>, id: number): Order[] {
  const out: Order[] = [];
  for (const o of orders) {
    const order = { ...o, stopId: ids.has(o.stopId) ? id : o.stopId };
    const last = out[out.length - 1];
    if (last && last.stopId === id && order.stopId === id) last.fullLoad ||= order.fullLoad;
    else out.push(order);
  }
  // The route goes round, so its ends meet too.
  if (out.length > 1 && out[0]!.stopId === id && out[out.length - 1]!.stopId === id) {
    const end = out.pop()!;
    out[0]!.fullLoad ||= end.fullLoad;
  }
  return out;
}

/** Makes several stations one and points all routes at it. Returns the station that is left. */
export function mergeStops(world: World, stops: readonly Stop[]): Stop {
  const [keep, ...rest] = [...stops].sort(byRank) as [Stop, ...Stop[]];
  if (rest.length === 0) return keep;
  const ids = new Set(rest.map((s) => s.id));
  for (const s of rest) {
    keep.tiles = [...keep.tiles, ...s.tiles];
    keep.kinds = [...keep.kinds, ...s.kinds];
    if (s.sheds) keep.sheds = [...(keep.sheds ?? []), ...s.sheds];
    if (s.bound) keep.bound = [...(keep.bound ?? []), ...s.bound];
    for (const [cargo, n] of Object.entries(s.waiting) as Array<[CargoId, number]>) {
      keep.waiting[cargo] = Math.min(economy.maxWaitingPerCargo, (keep.waiting[cargo] ?? 0) + n);
    }
    for (const t of s.tiles) {
      world.stopAt[t] = keep.id;
      world.dirty.add(t);
    }
    world.stops.delete(s.id);
  }
  redirect(world, ids, keep.id);
  for (const t of keep.tiles) world.dirty.add(t);
  Object.assign(keep, stopCatchment(world.map, keep));
  for (const v of world.vehicles) {
    if (ids.has(v.loadingAt)) v.loadingAt = keep.id;
    if (ids.has(v.lastStopId)) v.lastStopId = keep.id;
    if (!v.orders.some((o) => ids.has(o.stopId))) continue;
    const heading = v.orders[v.orderIndex]?.stopId ?? -1;
    const at = ids.has(heading) ? keep.id : heading;
    // How many times the target came by earlier in the route, so the same visit is picked again.
    const before = mergedOrders(v.orders.slice(0, v.orderIndex + 1), ids, keep.id).filter((o) => o.stopId === at).length;
    v.orders = mergedOrders(v.orders, ids, keep.id);
    let seen = 0;
    const k = v.orders.findIndex((o) => o.stopId === at && ++seen === before);
    v.orderIndex = Math.max(0, k);
  }
  return keep;
}

/** Where a vehicle stands when it calls at a stop, for measuring how far cargo has travelled. */
export function callTile(world: World, stop: Stop, v: Vehicle): number {
  if (v.model === 'train') return tilesOf(stop, 'rail')[0] ?? stop.tile;
  if (isPlane(v)) return tilesOf(stop, 'air')[0] ?? stop.tile;
  if (isShip(v)) {
    const at = quayAt(world, v.tile);
    return stop.tiles.includes(at) ? at : (tilesOf(stop, 'dock')[0] ?? stop.tile);
  }
  return stop.tiles.includes(v.tile) ? v.tile : stop.tile;
}
