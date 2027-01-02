/**
 * Trains (GDD 5.2–5.3): a locomotive plus wagons that carry one cargo; a passenger train may have mail vans too.
 *
 * Safety rule: before a train sets off, it reserves every track tile on its
 * way to the next platform (or depot). Tiles reserved by another train cannot
 * be used, so trains never meet on the same track; they wait instead. Path
 * finding routes around reserved tiles, so stations with two platforms let
 * trains pass each other. If the way is taken, a train goes as far as a passing
 * track (see passing.ts) and waits there. Signals the player places are places
 * to wait as well (see signals.ts): a train then takes the line from one to the
 * next. Tiles behind it are released as it moves.
 */
import economy from '../data/economy.json' with { type: 'json' };
import vehicleData from '../data/vehicles.json' with { type: 'json' };
import type { CargoId } from './cargo.ts';
import { DIRS, TICKS_PER_DAY, dirBetween } from './constants.ts';
import { tileLength } from './diagonal.ts';
import { loadMore, stopAccepts, stopSupplies, unloadAndLoad } from './economy.ts';
import { isElectric, lacksWires, noWires } from './electric.ts';
import { SERVICE_TICKS, needsService, servicedReliability } from './events.ts';
import { isLocked, keepsLineOpen, leavesLineOpen, opensLine, usesSignals } from './lookahead.ts';
import { holdLine, spanClosed } from './drawbridges.ts';
import { isRoadVehicle } from './shipModels.ts';
import { hasSiding, pathToSiding, waitingTrains } from './passing.ts';
import { atSignal, signalStops, trackPath, wrongWays } from './signals.ts';
import { tilesOf } from './stations.ts';
import { trimRiders } from './travel.ts';
import { linkedTile } from './tunnels.ts';
import type { LocoId, Order, Vehicle } from './types.ts';
import { logDeparture } from './advice.ts';
import { applyReplacement } from './fleet.ts';
import type { World } from './world.ts';

const T = vehicleData.trains;
export interface LocoInfo {
  name: string;
  speedKmh: number;
  price: number;
  runningCost: number;
  fromYear: number;
  /** Needs overhead wires. */
  electric?: boolean;
}
export const LOCOS = T.locomotives as Record<LocoId, LocoInfo>;
export const LOCO_IDS = Object.keys(LOCOS) as LocoId[];
export const LOCOMOTIVE = LOCOS.kestrel;
export type WagonType = keyof typeof T.wagons;
interface WagonFigures {
  capacity: number;
  price: number;
  runningCost: number;
}
export const WAGONS = T.wagons as Record<WagonType, WagonFigures & { name: string; cargo: CargoId[]; steel: WagonFigures }>;
/** The year when steel wagons, which carry more, take the place of the old ones in the depots. */
export const STEEL_FROM = T.steelFrom;
/** The figures of a wagon of the old type or of steel. */
const wagonOf = (type: WagonType, steel: boolean): WagonFigures => (steel ? WAGONS[type].steel : WAGONS[type]);
export const wagonFor = (cargo: CargoId, steel: boolean): WagonFigures => wagonOf(wagonTypeFor(cargo), steel);
export const wagonName = (cargo: CargoId, steel: boolean): string => `${steel ? 'steel ' : ''}${WAGONS[wagonTypeFor(cargo)].name.toLowerCase()}`;
/** Whether a train has steel wagons, or is about to get them. */
export const nextSteel = (v: Vehicle): boolean => v.pendingSteel ?? v.steel === true;
export const MAX_WAGONS = T.maxStationLength * T.carsPerTile - 1;

const LOADING_TICKS = vehicleData.loadingDays * TICKS_PER_DAY;
const RETRY_TICKS = Math.round(TICKS_PER_DAY / 3);
/** A train that has waited this long goes when it can, even if others may have to wait for it. */
const PATIENCE_TICKS = 10 * TICKS_PER_DAY;
/** After this long it looks for a way to unlock the line by backing off. */
const BACK_OFF_TICKS = 20 * TICKS_PER_DAY;
const STUCK_TICKS = T.stuckNewsDays * TICKS_PER_DAY;

export function wagonTypeFor(cargo: CargoId): WagonType {
  return (Object.keys(WAGONS) as WagonType[]).find((w) => WAGONS[w].cargo.includes(cargo))!;
}

/** How many tiles a train with this many wagons covers (two cars per tile). */
export function trainLength(wagons: number): number {
  return Math.ceil((1 + wagons) / T.carsPerTile);
}

/** Mail vans in a passenger train; there is always at least one coach. */
export const mostMailVans = (wagons: number): number => Math.min(T.maxMailVans, wagons - 1);
export const mailVans = (v: Vehicle): number => v.mail?.wagons ?? 0;
/** The mail vans a train has, or is about to get. */
export const nextMailVans = (v: Vehicle): number => v.pendingMail ?? mailVans(v);

/** The price of `wagons` wagons, `mail` of them mail vans. */
const wagonsPrice = (cargo: CargoId, wagons: number, mail: number, steel: boolean): number => (wagons - mail) * wagonFor(cargo, steel).price + mail * wagonFor('mail', steel).price;

export function trainPrice(cargo: CargoId, wagons: number, loco: LocoId = 'kestrel', mail = 0, steel = false): number {
  return LOCOS[loco].price + wagonsPrice(cargo, wagons, mail, steel);
}

/** Gives a train this many mail vans; what does not fit any more is lost. */
export function setMailVans(v: Vehicle, wagons: number): void {
  if (wagons <= 0) {
    delete v.mail;
    return;
  }
  const capacity = trainCapacity('mail', wagons, v.steel);
  v.mail = { ...(v.mail ?? { cargo: 'mail', load: 0, loadFrom: -1, loadTick: 0 }), wagons, capacity };
  v.mail.load = Math.min(v.mail.load, capacity);
}

export function trainRunningCost(v: Vehicle): number {
  return LOCOS[v.loco].runningCost + (v.wagons - mailVans(v)) * wagonFor(v.cargo, !!v.steel).runningCost + mailVans(v) * wagonFor('mail', !!v.steel).runningCost;
}

export function trainCapacity(cargo: CargoId, wagons: number, steel = false): number {
  return wagons * wagonFor(cargo, steel).capacity;
}


// ---------------------------------------------------------------------------
// Reservations

/** Depot tiles are never reserved: trains inside a depot are off the track. */
function reserve(world: World, v: Vehicle, tiles: Iterable<number>): void {
  for (const t of tiles) if (!(world.depotAt[t]! >= 0)) world.railReserved[t] = v.id;
}

/** A train standing in a depot (just bought or being serviced) is off the track. */
export function inDepot(world: World, v: Vehicle): boolean {
  return world.depotAt[v.tile]! >= 0 && v.trail.length === 0;
}

/** Releases everything the train holds except the tiles it stands on. */
export function releaseAhead(world: World, v: Vehicle): void {
  const keep = new Set([v.tile, ...v.trail]);
  for (const t of v.path) {
    if (!keep.has(t) && world.railReserved[t] === v.id) world.railReserved[t] = -1;
  }
}

export function releaseAll(world: World, v: Vehicle): void {
  for (let i = 0; i < world.railReserved.length; i++) if (world.railReserved[i] === v.id) world.railReserved[i] = -1;
}

/** Track without wires that an electric train has to keep off, if it is one. */
const offWires = (world: World, v: Vehicle): ((t: number) => boolean) | undefined => (isElectric(v.loco) ? noWires(world) : undefined);

const freeFor = (world: World, v: Vehicle): ((t: number) => boolean) => {
  const off = offWires(world, v);
  return (t) => {
    const r = world.railReserved[t]!;
    return (r !== -1 && r !== v.id) || off?.(t) === true;
  };
};

// ---------------------------------------------------------------------------
// Planning

function targetStop(world: World, v: Vehicle) {
  const o = v.orders[v.orderIndex];
  return o ? world.stops.get(o.stopId) : undefined;
}

/** Extends a path that just reached a platform to the far end of it. */
export function toPlatformEnd(world: World, path: number[], stopId: number, blocked: (t: number) => boolean): number[] {
  const w = world.map.width;
  if (path.length < 2) return path;
  const out = path.slice();
  for (let guard = 0; guard < 8; guard++) {
    const a = out[out.length - 2]!;
    const b = out[out.length - 1]!;
    const d = dirBetween(w, a, b);
    const bx = b % w;
    const by = (b - bx) / w;
    const dx = d === 2 ? 1 : d === 8 ? -1 : 0;
    const dy = d === 4 ? 1 : d === 1 ? -1 : 0;
    const c = (by + dy) * w + (bx + dx);
    if (world.stopAt[c] !== stopId || (world.rails[b]! & d) === 0) break;
    if (blocked(c)) break;
    out.push(c);
  }
  return out;
}

/** Where a train wants to go now: every tile of the platforms or its depot. Null without a route. */
function destination(world: World, v: Vehicle): { goals: Set<number>; stopId: number } | null {
  v.orders = v.orders.filter((o) => world.stopFits(o.stopId, v.model));
  if (v.goingToDepot) {
    const depot = world.depots.get(v.depotId);
    if (depot?.kind === 'rail') return { goals: new Set([depot.tile]), stopId: -1 };
    v.goingToDepot = false;
    v.serviceRequested = false;
    v.lastServiceDay = world.day;
  }
  if (v.orders.length < 2) return null;
  v.orderIndex %= v.orders.length;
  const stop = targetStop(world, v)!;
  return { goals: new Set(tilesOf(stop, 'rail')), stopId: stop.id };
}

/**
 * The tiles a train may stop on now. Two trains can share a platform, but on a
 * single line they easily lock each other in there; if there is a passing track
 * to wait on instead, the second one waits there.
 */
function openGoals(world: World, to: { goals: Set<number>; stopId: number }, blocked: (t: number) => boolean, canWait: boolean): Set<number> {
  if (to.stopId < 0) return to.goals;
  return canWait ? openPlatforms(world, to.goals, blocked) : new Set([...to.goals].filter((t) => !blocked(t)));
}

/** The tiles of the platforms that no other train uses at all. */
export function openPlatforms(world: World, platforms: ReadonlySet<number>, blocked: (t: number) => boolean): Set<number> {
  const { width } = world.map;
  const taken = new Set([...platforms].filter(blocked));
  for (const t of taken) {
    for (const d of DIRS) {
      const n = linkedTile(world.rails, width, world.size, t, d);
      if (n >= 0 && platforms.has(n)) taken.add(n);
    }
  }
  return new Set([...platforms].filter((t) => !taken.has(t)));
}

/**
 * Finds and reserves a route to the next platform or the depot, or to a passing
 * track on the way. If the train has to reverse, it turns around first. Returns
 * false when the train has to wait where it is.
 */
export function planTrain(world: World, v: Vehicle): boolean {
  const to = destination(world, v);
  if (!to) {
    v.state = 'idle';
    return false;
  }
  // Cars still in the depot door do not keep the train from setting off the other way.
  while (v.trail.length > 0 && world.depotAt[v.trail[v.trail.length - 1]!]! >= 0) v.behind = v.trail.pop()!;
  const blocked = freeFor(world, v);
  const tail = v.trail.length > 0 ? v.trail[v.trail.length - 1]! : v.tile;
  const beforeTail = v.trail.length > 1 ? v.trail[v.trail.length - 2]! : v.trail.length === 1 ? v.tile : -1;
  /** The shorter way of going on ahead and setting off backwards. */
  const shorter = (goals: Set<number>, taken: ((t: number) => boolean) | undefined = offWires(world, v)): { path: number[]; back: boolean } | null => {
    const forward = trackPath(world, v.tile, goals, v.trail[0] ?? -1, taken);
    const backward = v.trail.length > 0 ? trackPath(world, tail, goals, beforeTail, taken) : null;
    if (backward && (!forward || backward.length + 1 < forward.length)) return { path: backward, back: true };
    return forward && { path: forward, back: false };
  };

  const ideal = shorter(to.goals);
  const from = ideal?.back ? beforeTail : (v.trail[0] ?? -1);
  const signals = usesSignals(world, v);
  const canWait = v.holding === true || signals || (ideal !== null && hasSiding(world, ideal.path, from, v.wagons));
  const open = openGoals(world, to, blocked, canWait);
  let way = ideal && shorter(open, blocked);
  let holding = false;
  const body = (back: boolean): number[] => (back ? [v.tile, ...v.trail].reverse() : [v.tile, ...v.trail]);
  /** On a line with passing tracks a train only moves if the others still get on. */
  const allowed = (path: number[], back: boolean, wait: boolean): boolean =>
    !canWait || v.stuckTicks > PATIENCE_TICKS || keepsLineOpen(world, v, [...path.slice(1).reverse(), ...body(back)], wait);
  if (signals && way && ideal && v.stuckTicks <= BACK_OFF_TICKS) {
    // Better to wait at a signal than to take the other trains' track or to turn round in front of it.
    const turns = way.back && !ideal.back && atSignal(world, v.tile, v.trail[0] ?? -1);
    if (turns || wrongWays(world, way.path) > wrongWays(world, ideal.path)) way = null;
  }
  const along = signals ? (way ?? ideal) : null;
  const signal = along && nextSignal(world, v, along.path, body(along.back), blocked);
  if (signal) {
    way = { path: signal, back: along.back };
    holding = true;
  } else if (way) {
    if (to.stopId >= 0) way.path = toPlatformEnd(world, way.path, to.stopId, blocked);
    if (!allowed(way.path, way.back, false)) way = null;
  }
  if (!way && ideal && canWait) {
    const siding = pathToSiding(world, ideal.path, from, v.wagons, blocked, waitingTrains(world), (path) => allowed(path, ideal.back, true));
    if (siding) {
      way = { path: siding, back: ideal.back };
      holding = true;
    }
  }
  if (!way && canWait && v.stuckTicks > BACK_OFF_TICKS && isLocked(world, v)) {
    way = backOff(world, v, shorter, (back) => (back ? beforeTail : (v.trail[0] ?? -1)), body, blocked);
    holding = way !== null;
  }
  if (!way) {
    v.state = 'lost';
    // The longer it has waited, the less often it looks again: looking ahead takes time.
    v.waitTicks = !canWait || v.stuckTicks < 3 * TICKS_PER_DAY ? RETRY_TICKS : v.stuckTicks < BACK_OFF_TICKS ? TICKS_PER_DAY : 4 * TICKS_PER_DAY;
    return false;
  }
  const { path } = way;
  if (way.back) {
    // Turn around: the last car becomes the front.
    const oldHead = v.tile;
    const rest = v.trail.slice(0, -1).reverse();
    v.tile = tail;
    v.trail = [...rest, oldHead];
    v.behind = -1;
  }
  // A one-tile train simply sets off the other way.
  if (v.trail.length === 0 && path[1] === v.behind) v.behind = -1;
  v.path = path;
  v.pathIndex = 0;
  v.progress = 0;
  v.holding = holding;
  reserve(world, v, path);
  reserve(world, v, [v.tile, ...v.trail]);
  v.stuckTicks = 0;
  v.stuckNotified = false;
  if (path.length === 1) {
    if (v.goingToDepot) enterDepot(world, v);
    else arrive(world, v);
  } else v.state = 'driving';
  return true;
}

type Way = { path: number[]; back: boolean };

/**
 * The first part of a path, up to the nearest signal that a train may wait at,
 * or null. Everything up to there is free, and from there the train and all
 * others can still get on. `body` is the train, or what is left of its way, from
 * the start of the path back.
 */
function nextSignal(world: World, v: Vehicle, path: readonly number[], body: readonly number[], blocked: (t: number) => boolean): number[] | null {
  for (const k of signalStops(world, path, body.slice(1), trainLength(v.wagons))) {
    const part = path.slice(0, k + 1);
    if (part.slice(1).some(blocked)) return null;
    if (leavesLineOpen(world, v, [...part.slice(1).reverse(), ...body])) return part;
  }
  return null;
}

/**
 * For a train in a locked line: a passing track or a free platform anywhere on
 * its network, also the wrong way, that lets the others get on. It waits there
 * and then goes on with its route.
 */
function backOff(
  world: World,
  v: Vehicle,
  shorter: (goals: Set<number>, taken?: (t: number) => boolean) => Way | null,
  avoid: (back: boolean) => number,
  body: (back: boolean) => number[],
  blocked: (t: number) => boolean,
): Way | null {
  const opens = (path: number[], back: boolean): boolean =>
    path.length > 1 && opensLine(world, v, [...path.slice(1).reverse(), ...body(back)]);
  for (const stop of world.stops.values()) {
    if (!world.stopFits(stop.id, v.model)) continue;
    const platforms = new Set(tilesOf(stop, 'rail'));
    const ideal = shorter(platforms);
    if (!ideal) continue;
    const siding = pathToSiding(world, ideal.path, avoid(ideal.back), v.wagons, blocked, waitingTrains(world), (p) => opens(p, ideal.back));
    if (siding) return { path: siding, back: ideal.back };
    if (world.longestPlatform(stop) < trainLength(v.wagons)) continue;
    const there = shorter(openPlatforms(world, platforms, blocked), blocked);
    if (!there) continue;
    const path = toPlatformEnd(world, there.path, stop.id, blocked);
    if (opens(path, there.back)) return { path, back: there.back };
  }
  return null;
}

/** A train on its way to a passing track goes on without stopping if the line ahead is free by now. */
function goOn(world: World, v: Vehicle): void {
  const to = destination(world, v);
  if (!to || v.path.length < 2) return;
  const [before, end] = [v.path[v.path.length - 2]!, v.path[v.path.length - 1]!];
  const blocked = freeFor(world, v);
  const seek = (goals: Set<number>, taken: ((t: number) => boolean) | undefined = offWires(world, v)): number[] | null =>
    trackPath(world, end, goals, before, taken);
  const allowed = (path: number[], wait: boolean): boolean =>
    !path.slice(1).some((t) => mine.has(t)) &&
    keepsLineOpen(world, v, [...path.slice(1).reverse(), ...v.path.slice(v.pathIndex).reverse(), ...v.trail], wait);
  const mine = new Set([v.tile, ...v.trail, ...v.path.slice(v.pathIndex)]);
  let more = seek(openGoals(world, to, blocked, true), blocked);
  if (usesSignals(world, v)) {
    const ideal = seek(to.goals);
    if (more && ideal && wrongWays(world, more) > wrongWays(world, ideal)) more = null;
    const along = more ?? ideal;
    const signal = along && nextSignal(world, v, along, [...v.path.slice(v.pathIndex).reverse(), ...v.trail], (t) => blocked(t) || mine.has(t));
    if (signal) {
      v.path = [...v.path, ...signal.slice(1)];
      v.holding = true;
      reserve(world, v, signal);
      return;
    }
  }
  if (more && to.stopId >= 0) more = toPlatformEnd(world, more, to.stopId, blocked);
  if (more && !allowed(more, false)) more = null;
  const holding = !more;
  if (!more) {
    const ideal = seek(to.goals);
    more = ideal && pathToSiding(world, ideal, before, v.wagons, blocked, waitingTrains(world), (path) => allowed(path, true));
  }
  if (!more || more.length < 2) return;
  v.path = [...v.path, ...more.slice(1)];
  v.holding = holding;
  reserve(world, v, more);
}

function arrive(world: World, v: Vehicle): void {
  const stop = targetStop(world, v);
  if (!stop) {
    planTrain(world, v);
    return;
  }
  v.state = 'loading';
  v.loadingAt = stop.id;
  v.waitTicks = LOADING_TICKS;
  v.arrivals++;
  v.lastStopId = stop.id;
  v.progress = 0;
  unloadAndLoad(world, v, stop);
}

function enterDepot(world: World, v: Vehicle): void {
  releaseAll(world, v);
  v.trail = [];
  v.behind = -1;
  v.state = 'servicing';
  v.waitTicks = SERVICE_TICKS;
  v.progress = 0;
  v.loadingAt = -1;
}

function depart(world: World, v: Vehicle): void {
  v.loadingAt = -1;
  if (v.orders.length > 1) logDeparture(v);
  v.orderIndex = (v.orderIndex + 1) % Math.max(1, v.orders.length);
  if (needsService(world, v) && world.depots.get(v.depotId)?.kind === 'rail') v.goingToDepot = true;
  planTrain(world, v);
}

/** A level crossing a train is about to use is closed to road traffic. */
export function crossingClosed(world: World, tile: number): boolean {
  const id = world.railReserved[tile]!;
  if (id < 0) return false;
  const train = world.vehicles.find((x) => x.id === id);
  if (!train) return false;
  if (train.tile === tile || train.trail.includes(tile)) return true;
  const k = train.path.indexOf(tile, train.pathIndex);
  return k >= 0 && k - train.pathIndex <= 3;
}

/** Where road vehicles wait in front of a level crossing, and the point from which they go on over it. */
export const ROAD_GATE = 0.36;
export const PAST_GATE = 0.42;
/** Where trains wait for a road vehicle on it, and how long at most: nothing on the road may hold them for ever. */
const TRAIN_GATE = 0.4;
const CROSSING_PATIENCE = 5 * TICKS_PER_DAY;

/** Whether a road vehicle is on the crossing or has already passed the gate in front of it. */
function roadVehicleOn(world: World, tile: number): boolean {
  return world.vehicles.some((x) => isRoadVehicle(x) && x.state === 'driving' && (x.tile === tile || (x.path[x.pathIndex + 1] === tile && x.progress > PAST_GATE)));
}

// ---------------------------------------------------------------------------
// Changing wagons

/**
 * What other wagons cost: new ones in full, less 75 % of the price of those
 * that go. Wagons of the same type stay on the train (negative = money back).
 */
export function wagonChangeCost(v: Vehicle, wagons: number, cargo: CargoId, mail = 0, steel = nextSteel(v)): number {
  const change = new Map<WagonFigures, number>();
  const count = (type: WagonType, n: number): void => {
    const w = wagonOf(type, n < 0 ? !!v.steel : steel);
    change.set(w, (change.get(w) ?? 0) + n);
  };
  count(wagonTypeFor(cargo), wagons - mail);
  count('mail', mail);
  count(wagonTypeFor(v.cargo), mailVans(v) - v.wagons);
  count('mail', -mailVans(v));
  let [bought, sold] = [0, 0];
  for (const [type, n] of change) {
    if (n > 0) bought += n * type.price;
    else sold -= n * type.price;
  }
  return bought - Math.round(sold * economy.sellValueFraction);
}

/** Whether a train carrying `cargo` would find both something to load and a buyer on its route. */
export function routeCarries(world: World, orders: readonly Order[], cargo: CargoId): boolean {
  const stops = orders.map((o) => world.stops.get(o.stopId)).filter((s) => s !== undefined);
  return stops.some((a) => stopSupplies(world, a).includes(cargo) && stops.some((b) => b !== a && stopAccepts(world, b, cargo)));
}

/** Gives a train standing in its depot the wagons that were asked for. */
export function applyWagonChange(world: World, v: Vehicle): void {
  const target = v.pendingWagons;
  const cargo = v.pendingCargo ?? v.cargo;
  const mail = nextMailVans(v);
  const steel = nextSteel(v);
  delete v.pendingCargo;
  delete v.pendingMail;
  delete v.pendingSteel;
  if (v.model !== 'train' || (target === v.wagons && cargo === v.cargo && mail === mailVans(v) && steel === !!v.steel)) return;
  const cost = wagonChangeCost(v, target, cargo, mail, steel);
  if (cost > 0 && !world.finance.canAfford(cost)) {
    v.pendingWagons = v.wagons;
    world.addNews(`Not enough money for the new wagons of ${v.name}`, 'bad', v.tile);
    return;
  }
  world.finance.spend('purchases', cost);
  v.price += wagonsPrice(cargo, target, mail, steel) - wagonsPrice(v.cargo, v.wagons, mailVans(v), !!v.steel);
  // What was on board does not belong in the new wagons.
  if (cargo !== v.cargo) {
    v.load = 0;
    delete v.riders;
  }
  v.cargo = cargo;
  v.wagons = target;
  if (steel) v.steel = true;
  else delete v.steel;
  v.capacity = trainCapacity(cargo, target - mail, steel);
  setMailVans(v, mail);
  v.load = Math.min(v.load, v.capacity);
  trimRiders(v);
  if (v.load === 0) v.loadFrom = -1;
}

// Moving

export function updateTrain(world: World, v: Vehicle): void {
  switch (v.state) {
    case 'idle':
      return;
    case 'servicing':
      if (--v.waitTicks > 0) return;
      v.reliability = servicedReliability(world, v);
      v.lastServiceDay = world.day;
      v.goingToDepot = false;
      v.serviceRequested = false;
      applyReplacement(world, v);
      applyWagonChange(world, v);
      if (!planTrain(world, v)) v.state = v.orders.length >= 2 ? 'lost' : 'idle';
      return;
    case 'loading': {
      if (--v.waitTicks > 0) return;
      const order = v.orders[v.orderIndex];
      const stop = targetStop(world, v);
      if (order && stop && order.fullLoad && !v.serviceRequested && v.load < v.capacity) {
        loadMore(world, v, stop);
        if (v.load < v.capacity) {
          v.waitTicks = TICKS_PER_DAY;
          return;
        }
      }
      depart(world, v);
      return;
    }
    case 'lost': {
      v.stuckTicks++;
      if (v.stuckTicks >= STUCK_TICKS && !v.stuckNotified) {
        v.stuckNotified = true;
        world.addNews(lacksWires(world, v) ? `${v.name} cannot go on: there are no wires over a part of its route` : `${v.name} has been waiting a month for free track – build a passing track`, 'bad', v.tile);
      }
      if (--v.waitTicks <= 0) planTrain(world, v);
      return;
    }
    case 'driving': {
      if (v.brokenTicks > 0) {
        v.brokenTicks--;
        return;
      }
      const next = v.path[v.pathIndex + 1];
      if (next === undefined) {
        planTrain(world, v);
        return;
      }
      const uphill = world.heightOf(next) > world.heightOf(v.tile);
      const tilesPerDay = LOCOS[v.loco].speedKmh * vehicleData.kmhToTilesPerDay;
      // A diagonal tile is shorter, so the train gets through it sooner.
      const lengthOf = (t: number): number => tileLength(world.rails, world.map.width, t);
      // It stops in front of a bridge that opens for a ship.
      const step = (tilesPerDay * (uphill ? T.uphillSpeedFactor : 1)) / TICKS_PER_DAY / lengthOf(v.progress < 0.5 ? v.tile : next);
      if (v.progress <= holdLine(v) && v.progress + step > holdLine(v) && next < world.size && world.map.water[next] !== 0 && spanClosed(world, next)) return;
      // Wait in front of a level crossing until the road vehicle on it has left.
      // Once past that point it drives on: a train must not stop on the crossing.
      if (next < world.size && world.roads[next] !== 0 && v.progress <= TRAIN_GATE && v.progress + step > TRAIN_GATE && roadVehicleOn(world, next)) {
        v.crossingTicks = (v.crossingTicks ?? 0) + 1;
        if (v.crossingTicks <= CROSSING_PATIENCE) return;
      }
      delete v.crossingTicks;
      v.progress += step;
      const length = trainLength(v.wagons);
      while (v.progress >= 1) {
        v.progress -= 1;
        const prev = v.tile;
        v.pathIndex++;
        v.tile = v.path[v.pathIndex]!;
        v.trail.unshift(prev);
        // Let go of tiles the last car has left.
        let covered = v.trail.reduce((sum, t) => sum + lengthOf(t), 0);
        while (v.trail.length > 0) {
          covered -= lengthOf(v.trail[v.trail.length - 1]!);
          if (covered < length - 1 - 1e-6) break;
          const gone = v.trail.pop()!;
          v.behind = gone;
          if (world.railReserved[gone] === v.id && gone !== v.tile && !v.trail.includes(gone)) {
            world.railReserved[gone] = -1;
          }
        }
        if (v.holding && v.path.length - 1 - v.pathIndex <= 2) goOn(world, v);
        if (v.pathIndex >= v.path.length - 1) {
          v.progress = 0;
          if (v.holding) {
            v.state = 'lost';
            v.waitTicks = RETRY_TICKS;
            return;
          }
          if (v.goingToDepot) enterDepot(world, v);
          else arrive(world, v);
          return;
        }
      }
      return;
    }
  }
}

/** Catchment radius used for stations, re-exported for the UI. */
export const STATION_RADIUS = economy.stationCatchmentRadius;
