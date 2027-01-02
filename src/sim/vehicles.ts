/**
 * Road vehicle behaviour (ships and planes share the parts about stops, routes and service; see ships.ts and planes.ts): drive to the next stop in the orders, unload and
 * load there, repeat. Vehicles queue behind each other in their lane, overtake
 * where the road is clear (see overtaking.ts) and wait
 * when the stop they are heading for is full.
 */
import economy from '../data/economy.json' with { type: 'json' };
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import type { CargoId, StopKind } from './cargo.ts';
import { PAST_GATE, ROAD_GATE, crossingClosed } from './trains.ts';
import { TICKS_PER_DAY } from './constants.ts';
import { tileLength } from './diagonal.ts';
import { loadMore, unloadAndLoad } from './economy.ts';
import { SERVICE_TICKS, needsService, servicedReliability } from './events.ts';
import { mustGiveWay, reserve, returnToLane, tryOvertake } from './overtaking.ts';
import { findRoadPath } from './pathfinding.ts';
import { holdLine, spanClosed } from './drawbridges.ts';
import { isRoadVehicle, isShip } from './shipModels.ts';
import { pathToHarbour, sail, shipAt } from './ships.ts';
import { berthOf, seaPath } from './water.ts';
import { fly, planFlight } from './planes.ts';
import { tilesOf } from './stations.ts';
import type { ModelId, Stop, Vehicle } from './types.ts';
import { logDeparture } from './advice.ts';
import { applyReplacement } from './fleet.ts';
import type { World } from './world.ts';

export interface ModelInfo {
  name: string;
  speedKmh: number;
  capacity: number;
  price: number;
  runningCost: number;
  cargo: CargoId[];
  stop: 'bus' | 'truck' | 'dock' | 'air';
  /** Planes: room for mail beside the passengers. */
  mail?: number;
  /** First year the model can be bought. */
  fromYear: number;
}

/** Everything that is not a train: road vehicles and ships. */
export type RoadModelId = Exclude<ModelId, 'train'>;
export const MODELS = vehicleData.models as Record<RoadModelId, ModelInfo>;

/** The kind of stop a vehicle model uses. */
export function stopKindFor(model: ModelId): StopKind {
  return model === 'train' ? 'rail' : MODELS[model].stop;
}

export function tilesPerDay(model: RoadModelId): number {
  return MODELS[model].speedKmh * vehicleData.kmhToTilesPerDay;
}

/** Share of their speed that buses and trucks keep on the way up a hill. */
export const UPHILL: number = vehicleData.uphillSpeedFactor;
export const climbs = (world: World, from: number, to: number): boolean => world.heightOf(to) > world.heightOf(from);

const LOADING_TICKS = vehicleData.loadingDays * TICKS_PER_DAY;
const RETRY_TICKS = vehicleData.lostRetryDays * TICKS_PER_DAY;
/** Minimum distance (in tiles) between two vehicles in the same lane. */
export const VEHICLE_GAP = 0.5;

function linked(world: World, a: number, b: number): boolean {
  const d = world.dirBetween(a, b);
  const back = world.dirBetween(b, a);
  return d !== 0 && (world.roads[a]! & d) !== 0 && (world.roads[b]! & back) !== 0;
}

export function targetStop(world: World, v: Vehicle) {
  const order = v.orders[v.orderIndex];
  return order ? world.stops.get(order.stopId) : undefined;
}

/** How many other road vehicles load at a stop tile or are on their way there. */
function takenAt(world: World, v: Vehicle, t: number): number {
  return world.vehicles.filter((o) => o !== v && isRoadVehicle(o) && (o.loadingAt >= 0 ? o.tile === t : o.state === 'driving' && !o.goingToDepot && o.path[o.path.length - 1] === t)).length;
}

/** Held up in a queue for a full stop tile, a vehicle goes to another one of the station that has room, such as a new one. */
function tryOtherTile(world: World, v: Vehicle, stop: Stop): void {
  const tiles = tilesOf(stop, stopKindFor(v.model));
  const goal = v.path[v.path.length - 1]!;
  if (tiles.length < 2 || v.passing || world.loadersAt(goal) < economy.maxLoadersPerStop) return;
  const next = v.path[v.pathIndex + 1]!;
  // Between two tiles it cannot turn back.
  const here = v.progress < 0.01;
  if (!here && next === goal) return;
  let best: number[] | null = null;
  for (const t of tiles) {
    if (t === goal || takenAt(world, v, t) >= economy.maxLoadersPerStop) continue;
    const path = findRoadPath(world.roads, world.map.width, world.map.height, here ? v.tile : next, t);
    if (!path || path.length < 2 || (!here && path[1] === v.tile) || (best && path.length >= best.length)) continue;
    best = path;
  }
  if (!best) return;
  v.path = here ? best : [v.tile, ...best];
  v.pathIndex = 0;
}

/**
 * The way to a stop. Of a station's tiles for this kind of vehicle it picks the
 * nearest with room, counting the vehicles that load there or are on their way.
 */
function pathToStop(world: World, v: Vehicle, stop: Stop): number[] | null {
  if (isShip(v)) return pathToHarbour(world, v, stop);
  const { width, height } = world.map;
  const tiles = tilesOf(stop, stopKindFor(v.model));
  if (tiles.length === 1) return findRoadPath(world.roads, width, height, v.tile, tiles[0]!);
  let best: number[] | null = null;
  let bestScore = Infinity;
  for (const t of tiles) {
    const path = findRoadPath(world.roads, width, height, v.tile, t);
    if (!path) continue;
    const taken = takenAt(world, v, t);
    const score = path.length + taken * 0.5 + Math.max(0, taken + 1 - economy.maxLoadersPerStop) * 100;
    if (score >= bestScore) continue;
    best = path;
    bestScore = score;
  }
  return best;
}

/** Plans a path to the stop (or depot) the vehicle is heading for. */
export function planToTarget(world: World, v: Vehicle): void {
  delete v.passing;
  v.orders = v.orders.filter((o) => world.stopFits(o.stopId, v.model));
  if (v.flight) {
    planFlight(world, v);
    return;
  }
  if (v.goingToDepot) {
    const depot = world.depots.get(v.depotId);
    const path = !depot
      ? null
      : isShip(v)
        ? seaPath(world, v.tile, berthOf(world, depot.tile))
        : findRoadPath(world.roads, world.map.width, world.map.height, v.tile, depot.tile);
    if (depot && path) {
      v.path = path;
      v.pathIndex = 0;
      v.progress = 0;
      if (path.length === 1) enterDepot(v);
      else v.state = 'driving';
      return;
    }
    // Depot gone or unreachable: skip this service and try again later.
    v.goingToDepot = false;
    v.serviceRequested = false;
    v.lastServiceDay = world.day;
  }
  if (v.orders.length < 2) {
    v.state = 'idle';
    v.path = [v.tile];
    v.pathIndex = 0;
    v.progress = 0;
    return;
  }
  v.orderIndex %= v.orders.length;
  const stop = targetStop(world, v)!;
  const path = pathToStop(world, v, stop);
  v.progress = 0;
  v.pathIndex = 0;
  if (!path) {
    v.state = 'lost';
    v.path = [v.tile];
    v.waitTicks = RETRY_TICKS;
    return;
  }
  v.path = path;
  if (path.length === 1) {
    if (isShip(v) ? !shipAt(world, v.tile, v) : world.loadersAt(v.tile) < economy.maxLoadersPerStop) arrive(world, v);
    else {
      // Already at the stop but it is full: try again shortly.
      v.state = 'lost';
      v.waitTicks = TICKS_PER_DAY / 2;
    }
  } else v.state = 'driving';
}

export function arrive(world: World, v: Vehicle): void {
  const stop = targetStop(world, v)!;
  v.state = 'loading';
  v.loadingAt = stop.id;
  v.waitTicks = LOADING_TICKS;
  v.arrivals++;
  v.lastStopId = stop.id;
  v.progress = 0;
  unloadAndLoad(world, v, stop);
}

function depart(world: World, v: Vehicle): void {
  v.loadingAt = -1;
  if (v.orders.length > 1) logDeparture(v);
  v.orderIndex = (v.orderIndex + 1) % Math.max(1, v.orders.length);
  if (needsService(world, v)) v.goingToDepot = true;
  planToTarget(world, v);
}

export function enterDepot(v: Vehicle): void {
  v.state = 'servicing';
  v.waitTicks = SERVICE_TICKS;
  v.progress = 0;
  v.loadingAt = -1;
}

/** Sends a vehicle to its depot for service as soon as possible. */
export function sendForService(world: World, v: Vehicle): boolean {
  if (!world.depots.has(v.depotId)) return false;
  v.serviceRequested = true;
  if (v.model === 'train') {
    // A train keeps its reserved path; it heads for the depot when it next
    // departs, or at once if it is waiting for free track.
    if (v.state === 'lost') v.goingToDepot = true;
    return true;
  }
  if (v.state === 'driving' || v.state === 'lost') {
    v.goingToDepot = true;
    planToTarget(world, v);
  }
  return true;
}

/** A vehicle in a lane: its progress along the edge and its id (to break ties). */
type LaneEntry = { progress: number; id: number };

/**
 * Lane occupancy for one tick: key = tile * 16 + direction bit -> vehicles on that
 * edge. `reserved` has the lanes that someone overtaking is borrowing.
 */
export interface Occupancy {
  lanes: Map<number, LaneEntry[]>;
  reserved: Set<number>;
}

export function buildOccupancy(world: World): Occupancy {
  const occ: Occupancy = { lanes: new Map(), reserved: new Set() };
  for (const v of world.vehicles) {
    if (v.state !== 'driving' || !isRoadVehicle(v)) continue;
    const next = v.path[v.pathIndex + 1];
    if (next === undefined) continue;
    if (v.passing) {
      reserve(world, occ, v);
      continue;
    }
    const key = v.tile * 16 + world.dirBetween(v.tile, next);
    const entry = { progress: v.progress, id: v.id };
    const list = occ.lanes.get(key);
    if (list) list.push(entry);
    else occ.lanes.set(key, [entry]);
  }
  return occ;
}

/** How far (in tiles) the vehicle may move before reaching the vehicle in front of it. */
function roomAhead(world: World, occ: Occupancy, v: Vehicle): number {
  const w = world.map.width;
  const a = v.tile;
  const b = v.path[v.pathIndex + 1]!;
  let room = Infinity;
  for (const q of occ.lanes.get(a * 16 + world.dirBetween(a, b)) ?? []) {
    // Vehicles side by side (e.g. leaving a depot together) queue up by id.
    const ahead = q.progress > v.progress || (q.progress === v.progress && q.id < v.id);
    if (ahead) room = Math.min(room, q.progress - v.progress);
  }
  // Vehicles that have already moved on from the next tile (not coming back towards us).
  const back = world.dirBetween(b, a);
  for (const bit of [1, 2, 4, 8]) {
    if (bit === back) continue;
    for (const q of occ.lanes.get(b * 16 + bit) ?? []) room = Math.min(room, 1 - v.progress + q.progress);
  }
  return room - VEHICLE_GAP / tileLength(world.roads, w, v.progress < 0.5 ? a : b);
}

/**
 * Whether a vehicle in front of a level crossing can drive right over it: no
 * train is coming on any of the tracks side by side, nobody ahead is still on
 * them, and there is room for it behind them.
 */
function wayOver(world: World, occ: Occupancy, v: Vehicle): boolean {
  const { path, pathIndex } = v;
  let k = pathIndex + 1;
  for (; k < path.length && world.rails[path[k]!] !== 0; k++) if (crossingClosed(world, path[k]!)) return false;
  const behind = path[k];
  if (behind === undefined) return true;
  for (let j = pathIndex; j < k; j++) {
    const lane = occ.lanes.get(path[j]! * 16 + world.dirBetween(path[j]!, path[j + 1]!)) ?? [];
    if (lane.some((q) => q.id !== v.id && (j > pathIndex || q.progress > PAST_GATE))) return false;
  }
  if (targetStop(world, v)?.id === world.stopAt[behind] && k === path.length - 1 && world.loadersAt(behind) >= economy.maxLoadersPerStop) return false;
  const gap = VEHICLE_GAP / tileLength(world.roads, world.map.width, behind);
  const back = world.dirBetween(behind, path[k - 1]!);
  return [1, 2, 4, 8].every((bit) => bit === back || (occ.lanes.get(behind * 16 + bit) ?? []).every((q) => q.progress >= gap));
}

/** Advances one vehicle by one simulation tick. */
export function updateVehicle(world: World, v: Vehicle, occ: Occupancy): void {
  switch (v.state) {
    case 'idle':
      return;
    case 'loading': {
      if (--v.waitTicks > 0) return;
      const order = v.orders[v.orderIndex];
      const stop = targetStop(world, v);
      if (order && stop && order.fullLoad && !v.serviceRequested && v.load < v.capacity) {
        loadMore(world, v, stop);
        if (v.load < v.capacity) {
          v.waitTicks = TICKS_PER_DAY; // check again tomorrow
          return;
        }
      }
      depart(world, v);
      return;
    }
    case 'lost':
      if (--v.waitTicks <= 0) planToTarget(world, v);
      return;
    case 'servicing':
      if (--v.waitTicks > 0) return;
      v.reliability = servicedReliability(world, v);
      v.lastServiceDay = world.day;
      v.goingToDepot = false;
      v.serviceRequested = false;
      applyReplacement(world, v);
      planToTarget(world, v);
      return;
    case 'driving': {
      if (isShip(v)) {
        sail(world, v);
        return;
      }
      if (v.flight) {
        fly(world, v);
        return;
      }
      if (v.brokenTicks > 0) {
        v.brokenTicks--; // standing still; vehicles behind have to wait
        return;
      }
      const next = v.path[v.pathIndex + 1];
      if (next === undefined || !linked(world, v.tile, next)) {
        planToTarget(world, v);
        return;
      }
      // A diagonal tile is shorter, so the vehicle gets through it sooner.
      const length = tileLength(world.roads, world.map.width, v.progress < 0.5 ? v.tile : next);
      let step = (tilesPerDay(v.model as RoadModelId) * world.roadSpeed * (climbs(world, v.tile, next) ? UPHILL : 1)) / TICKS_PER_DAY / length;
      if (v.passing) returnToLane(world, v);
      if (!v.passing) {
        const room = roomAhead(world, occ, v);
        // Held up: every few ticks it looks whether it can get past.
        if (room >= step || (world.tick + v.id) % 4 !== 0 || !tryOvertake(world, occ, v)) step = Math.min(step, room);
      }
      if (v.passing && v.pathIndex === v.passing.until - 1) step = Math.min(step, 0.98 - v.progress);
      if (mustGiveWay(world, occ, v)) step = Math.min(step, 1 - VEHICLE_GAP - v.progress);
      // Stop in front of a level crossing while a train is coming, or without room to leave it again.
      // (one that is already past the gate drives on; the train waits for it).
      if (world.rails[next] !== 0 && v.progress <= PAST_GATE && !wayOver(world, occ, v)) step = Math.min(step, ROAD_GATE - v.progress);
      // The same in front of a bridge that opens for a ship.
      if (world.map.water[next] !== 0 && v.progress <= holdLine(v) && spanClosed(world, next)) step = Math.min(step, holdLine(v) - 0.02 - v.progress);
      // Wait in front of a full stop.
      const stop = v.goingToDepot ? undefined : targetStop(world, v);
      const lastEdge = v.pathIndex === v.path.length - 2;
      if (stop && lastEdge && world.loadersAt(next) >= economy.maxLoadersPerStop) {
        step = Math.min(step, 1 - VEHICLE_GAP - v.progress);
      }
      if (step <= 0) {
        if (stop && (world.tick + v.id) % (TICKS_PER_DAY / 2) === 0) tryOtherTile(world, v, stop);
        return;
      }
      v.progress += step;
      while (v.progress >= 1) {
        v.progress -= 1;
        v.pathIndex++;
        v.tile = v.path[v.pathIndex]!;
        if (v.pathIndex >= v.path.length - 1) {
          if (v.goingToDepot) enterDepot(v);
          else if (targetStop(world, v)?.id === world.stopAt[v.tile]) arrive(world, v);
          else planToTarget(world, v); // the stop was moved or taken away
          return;
        }
        const after = v.path[v.pathIndex + 1]!;
        if (!linked(world, v.tile, after)) {
          planToTarget(world, v);
          return;
        }
      }
      return;
    }
  }
}
