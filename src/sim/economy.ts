/**
 * Production, catchment areas, acceptance and delivery (GDD 4 and 6).
 *
 * Industries and towns put cargo into the stops around them that are served
 * by a vehicle carrying that cargo. Cargo has no fixed destination: it is
 * paid for at any stop that accepts it.
 */
import economy from '../data/economy.json' with { type: 'json' };
import industries from '../data/industries.json' with { type: 'json' };
import { Occupant, type GameMap, type IndustryType } from '../mapgen/types.ts';
import { standTile } from './airports.ts';
import { TOWN_ACCEPTS, deliveryPayment, timeFactor, type CargoId } from './cargo.ts';
import { TICKS_PER_DAY } from './constants.ts';
import { callTile, handles } from './stations.ts';
import { POWER } from './power.ts';
import { farmFactor } from './weather.ts';
import { countDelivery } from './contracts.ts';
import { subsidyMultiplier } from './subsidies.ts';
import { recordTownCargo } from './towns.ts';
import { addTravellers, alight, board, settle, townsFrom, travelFactor } from './travel.ts';
import type { Hold, IndustryStats, Stop, Vehicle } from './types.ts';
import { logDelivery } from './advice.ts';
import type { World } from './world.ts';

interface IndustryInfo {
  name: string;
  produces: CargoId[];
  accepts: CargoId[];
  productionPerMonth: number;
}

export function industryInfo(type: IndustryType): IndustryInfo {
  return (industries as unknown as Record<IndustryType, IndustryInfo>)[type];
}

const DAYS_PER_MONTH = 30;

/** Finds industries and towns within the catchment radius of a stop's tiles. */
export function computeCatchment(
  map: GameMap,
  tiles: number | readonly number[],
  radius: number = economy.catchmentRadius,
): { industries: number[]; towns: number[] } {
  const r = radius;
  const { width, height } = map;
  const inds = new Set<number>();
  const towns = new Set<number>();
  for (const tile of typeof tiles === 'number' ? [tiles] : tiles) {
    const x0 = tile % width;
    const y0 = (tile - x0) / width;
    for (let y = Math.max(0, y0 - r); y <= Math.min(height - 1, y0 + r); y++) {
      for (let x = Math.max(0, x0 - r); x <= Math.min(width - 1, x0 + r); x++) {
        const i = y * width + x;
        if (map.occupant[i] === Occupant.Industry) inds.add(map.occupantId[i]!);
        if (map.occupant[i] === Occupant.Town) towns.add(map.occupantId[i]!);
      }
    }
  }
  return { industries: [...inds].sort((a, b) => a - b), towns: [...towns].sort((a, b) => a - b) };
}

/** True if the stop takes deliveries of this cargo. */
export function stopAccepts(world: World, stop: Stop, cargo: CargoId): boolean {
  if (!handles(stop, cargo)) return false;
  if (TOWN_ACCEPTS.includes(cargo) && stop.towns.length > 0) return true;
  return stop.industries.some(
    (id) => !isClosed(world, id) && industryInfo(world.map.industries[id]!.type).accepts.includes(cargo),
  );
}

export function isClosed(world: World, industryId: number): boolean {
  return world.industryStats[industryId]?.closed ?? true;
}

/** Cargo types that can be picked up at a stop (from industries/towns around it). */
export function stopSupplies(world: World, stop: Stop): CargoId[] {
  const out = new Set<CargoId>();
  for (const id of stop.industries) {
    if (isClosed(world, id)) continue;
    for (const c of industryInfo(world.map.industries[id]!.type).produces) out.add(c);
  }
  if (stop.towns.length > 0) {
    out.add('passengers');
    out.add('mail');
  }
  return [...out].filter((c) => handles(stop, c));
}

/** Stops served for each cargo: a vehicle carrying that cargo has the stop in its orders. */
function servedStops(world: World): Map<CargoId, Set<number>> {
  const served = new Map<CargoId, Set<number>>();
  for (const v of world.vehicles) {
    for (const cargo of v.mail ? [v.cargo, v.mail.cargo] : [v.cargo]) {
      let set = served.get(cargo);
      if (!set) served.set(cargo, (set = new Set()));
      for (const o of v.orders) set.add(o.stopId);
    }
  }
  return served;
}

/**
 * Industries at work: a vehicle's route links them to a buyer (for a source) or
 * a supplier (for a factory or power station); a steel mill needs both coal and
 * ore. Only these smoke on the map.
 */
export function workingIndustries(world: World): Set<number> {
  const working = new Set<number>();
  /** What is brought to the industries that need more than one input. */
  const inputs = new Map<number, Set<CargoId>>();
  for (const v of world.vehicles) {
    // Without a road to the next stop nothing gets through (a "lost" train is only waiting).
    if (v.state === 'idle' || (v.state === 'lost' && v.model !== 'train')) continue;
    const stops = v.orders.map((o) => world.stops.get(o.stopId)).filter((s): s is Stop => s !== undefined);
    for (const a of stops) {
      if (!stopSupplies(world, a).includes(v.cargo)) continue;
      const buyers = stops.filter((b) => b !== a && stopAccepts(world, b, v.cargo));
      if (buyers.length === 0) continue;
      const mark = (stop: Stop, role: 'produces' | 'accepts'): void => {
        for (const id of stop.industries) {
          const info = industryInfo(world.map.industries[id]!.type);
          if (isClosed(world, id) || !info[role].includes(v.cargo)) continue;
          if (info.accepts.length > 1) {
            if (role === 'accepts') inputs.set(id, (inputs.get(id) ?? new Set()).add(v.cargo));
          } else working.add(id);
        }
      };
      mark(a, 'produces');
      for (const b of buyers) mark(b, 'accepts');
    }
  }
  for (const [id, got] of inputs) if (got.size === industryInfo(world.map.industries[id]!.type).accepts.length) working.add(id);
  return working;
}

/** Splits an amount evenly, whole units only. */
function evenly(amount: number, parts: number): number[] {
  return Array.from({ length: parts }, (_, k) => Math.floor(amount / parts) + (k < amount % parts ? 1 : 0));
}

/** What each stop gets: the companies at a place share alike, and so do the stops of one company. */
export function sharesOf(stops: readonly Stop[], amount: number): number[] {
  const owners = [...new Set(stops.map((s) => s.owner ?? 0))].sort((a, b) => a - b);
  const out = new Array<number>(stops.length).fill(0);
  const each = evenly(amount, owners.length);
  owners.forEach((owner, o) => {
    const own = stops.map((_, k) => k).filter((k) => (stops[k]!.owner ?? 0) === owner);
    evenly(each[o]!, own.length).forEach((n, k) => (out[own[k]!] = n));
  });
  return out;
}

/** Hands `amount` of cargo to the served stops around a source. Returns how much was taken. */
function distribute(
  world: World,
  served: Map<CargoId, Set<number>>,
  cargo: CargoId,
  amount: number,
  wants: (stop: Stop) => boolean,
): number {
  if (amount <= 0) return 0;
  const set = served.get(cargo);
  if (!set) return 0;
  const targets: Stop[] = [];
  for (const id of set) {
    const stop = world.stops.get(id);
    if (stop && handles(stop, cargo) && wants(stop)) targets.push(stop);
  }
  if (targets.length === 0) return 0;
  targets.sort((a, b) => a.id - b.id);
  let taken = 0;
  sharesOf(targets, amount).forEach((add, k) => {
    const stop = targets[k]!;
    const now = stop.waiting[cargo] ?? 0;
    const put = Math.min(add, Math.max(0, economy.maxWaitingPerCargo - now));
    stop.waiting[cargo] = now + put;
    taken += put;
  });
  return taken;
}

/** One day of production at all industries and towns. */
export function produceDaily(world: World): void {
  const { map } = world;
  const served = servedStops(world);

  map.industries.forEach((ind, id) => {
    const info = industryInfo(ind.type);
    const stats = world.industryStats[id]!;
    if (stats.closed || ind.type === 'power_station') return; // see power.ts
    const striking = stats.strikeMonths > 0 && !stats.strikeWarned;
    let made = 0;
    if (striking) {
      made = 0; // nothing is made during a strike; deliveries pile up
    } else if (info.accepts.length > 1) {
      // As much of each input as there is of the scarcer one; the rest waits.
      const each = Math.min(stats.stock, stats.secondStock);
      stats.stock -= each;
      stats.secondStock -= each;
      made = each * 2;
    } else if (info.accepts.length > 0) {
      // Processing industries turn delivered input into output 1:1.
      made = stats.stock;
      stats.stock = 0;
    } else {
      const boost = (stats.boostMonths > 0 ? stats.boost : 1) * (ind.type === 'farm' ? farmFactor(world.day) : 1);
      stats.carry += (stats.production * boost) / DAYS_PER_MONTH;
      made = Math.floor(stats.carry);
      stats.carry -= made;
    }
    if (made <= 0) return;
    for (const cargo of info.produces) {
      stats.producedThisMonth += made;
      stats.transportedThisMonth += distribute(world, served, cargo, made, (s) => s.industries.includes(id));
    }
  });

  map.towns.forEach((town, id) => {
    const carry = world.townCarry[id]!;
    const festival = world.modifiers.festivals.has(id) ? world.festivalMultiplier : 1;
    const stops = [...(served.get('passengers') ?? [])].sort((a, b) => a - b).map((s) => world.stops.get(s)).filter((s): s is Stop => s !== undefined && s.towns.includes(id));
    const reach = stops.map((s) => townsFrom(world, s).size);
    carry.passengers += (town.population * economy.townPassengersPerPopulation * festival * Math.max(1, travelFactor(Math.max(0, ...reach)))) / DAYS_PER_MONTH;
    carry.mail += (town.population * economy.townMailPerPopulation) / DAYS_PER_MONTH;
    for (const cargo of ['passengers', 'mail'] as const) {
      const made = Math.floor(carry[cargo]);
      carry[cargo] -= made;
      if (cargo === 'mail') distribute(world, served, cargo, made, (s) => s.towns.includes(id));
      else {
        const open = stops.filter((_, k) => reach[k]! > 0);
        const shares = sharesOf(open, made);
        open.forEach((s, k) => addTravellers(world, s, id, shares[k]!));
      }
    }
  });
  for (const s of world.stops.values()) settle(world, s);
}

const isSecond = (world: World, id: number, cargo: CargoId): boolean => industryInfo(world.map.industries[id]!.type).accepts[1] === cargo;

/** How much of an input an industry has waiting. */
export function inStore(world: World, id: number, cargo: CargoId): number {
  const stats = world.industryStats[id]!;
  return isSecond(world, id, cargo) ? stats.secondStock : stats.stock;
}

export function newIndustryStats(production: number): IndustryStats {
  return {
    stock: 0,
    secondStock: 0,
    carry: 0,
    producedThisMonth: 0,
    transportedThisMonth: 0,
    producedLastMonth: 0,
    transportedLastMonth: 0,
    receivedThisMonth: 0,
    receivedLastMonth: 0,
    powerThisMonth: 0,
    powerLastMonth: 0,
    production,
    unservedMonths: 0,
    closingIn: 0,
    closed: false,
    boost: 1,
    boostMonths: 0,
    strikeMonths: 0,
    strikeWarned: false,
  };
}

/**
 * A vehicle has arrived at a stop in its orders: deliver what the stop accepts,
 * then load what is waiting. Returns the payment made.
 */
export function unloadAndLoad(world: World, v: Vehicle, stop: Stop): number {
  const here = callTile(world, stop, v);
  let paid = v.riders ? travellersArrive(world, v, stop, here) : deliver(world, v, v, stop, here);
  if (v.mail) paid += deliver(world, v, v.mail, stop, here);
  loadMore(world, v, stop);
  return paid;
}

/** Hands over what is in a hold if the stop takes it. Returns the payment. */
function deliver(world: World, v: Vehicle, hold: Hold, stop: Stop, here: number): number {
  const { cargo, load } = hold;
  if (load <= 0 || world.stopAt[hold.loadFrom] === stop.id || !stopAccepts(world, stop, cargo)) return 0;
  const w = world.map.width;
  const fx = hold.loadFrom % w;
  const fy = (hold.loadFrom - fx) / w;
  const tx = here % w;
  const ty = (here - tx) / w;
  const distance = Math.abs(fx - tx) + Math.abs(fy - ty);
  const days = (world.tick - hold.loadTick) / TICKS_PER_DAY;
  const from = world.stops.get(world.stopAt[hold.loadFrom] ?? -1);
  const bonus = subsidyMultiplier(world, cargo, from, stop);
  const paid = Math.round(deliveryPayment(cargo, load, distance, days) * world.modifiers.payment * world.rules.payment * bonus);
  // The advice about a route is about its main cargo.
  if (hold === v) logDelivery(v, timeFactor(cargo, days), distance);
  receive(world, v, paid);
  // Processing industries in the catchment receive the delivered input.
  // With several to choose from, the one with the least in store gets it.
  let factory: number | undefined;
  let least = Infinity;
  for (const id of stop.industries) {
    if (isClosed(world, id) || !industryInfo(world.map.industries[id]!.type).accepts.includes(cargo)) continue;
    const have = inStore(world, id, cargo);
    if (have < least) [factory, least] = [id, have];
  }
  if (factory !== undefined) {
    const stats = world.industryStats[factory]!;
    if (isSecond(world, factory, cargo)) stats.secondStock += load;
    else stats.stock += load;
    stats.receivedThisMonth += load;
    if (world.map.industries[factory]!.type === 'power_station') stats.stock = Math.min(stats.stock, POWER.maxStore);
  }
  if (world.actor === 0) world.delivered[cargo] = (world.delivered[cargo] ?? 0) + load;
  recordTownCargo(world, stop.towns, cargo, load, true);
  countDelivery(world, cargo, load, from, stop);
  hold.load = 0;
  return paid;
}

/** The money for a delivery. */
function receive(world: World, v: Vehicle, paid: number): void {
  world.finance.earn(paid);
  v.profitThisYear += paid;
  if (world.actor > 0) return;
  // Planes show it at their own stand, and passengers and mail as one amount.
  const tile = v.flight ? standTile(world, v.flight) : v.tile;
  const last = world.deliveries[world.deliveries.length - 1];
  if (last && last.tick === world.tick && last.tile === tile) last.amount += paid;
  else world.deliveries.push({ tile, amount: paid, tick: world.tick });
  if (world.deliveries.length > 50) world.deliveries.shift();
}

/**
 * Passengers get off: at the end of their journey, or to change. Each ride is
 * paid for how much closer it brought them, so a detour is not worth more. On
 * a journey with changes the time counts as if all of it went at this pace:
 * many short rides do not pass for one quick one.
 */
function travellersArrive(world: World, v: Vehicle, stop: Stop, here: number): number {
  const w = world.map.width;
  const apart = (a: number, b: number): number => Math.abs((a % w) - (b % w)) + Math.abs(Math.floor(a / w) - Math.floor(b / w));
  const off = alight(world, v, stop);
  if (off.length === 0) return 0;
  let paid = 0;
  let [people, far, pace] = [0, 0, 0];
  for (const g of off) {
    const goal = g.arrived || g.to < 0 ? here : world.stops.get(g.to)!.tile;
    const distance = Math.max(0, apart(g.from, goal) - apart(here, goal));
    const town = world.map.towns[g.home];
    const whole = !town || (g.arrived && world.stops.get(world.stopAt[g.from] ?? -1)?.towns.includes(g.home)) ? distance : apart(town.y * w + town.x, goal);
    const days = ((world.tick - g.tick) / TICKS_PER_DAY) * (distance > 0 ? Math.max(1, whole / distance) : 1);
    const from = { towns: g.home < 0 ? [] : [g.home], industries: [] };
    const bonus = g.arrived ? subsidyMultiplier(world, 'passengers', from, stop) : 1;
    paid += deliveryPayment('passengers', g.n, distance, days) * bonus;
    people += g.n;
    far += distance * g.n;
    pace += timeFactor('passengers', days) * g.n;
    if (!g.arrived) continue;
    if (world.actor === 0) world.delivered.passengers = (world.delivered.passengers ?? 0) + g.n;
    recordTownCargo(world, stop.towns, 'passengers', g.n, true);
    countDelivery(world, 'passengers', g.n, from, stop);
  }
  paid = Math.round(paid * world.modifiers.payment * world.rules.payment);
  logDelivery(v, pace / people, far / people);
  receive(world, v, paid);
  return paid;
}

/** Moves waiting cargo onto the vehicle, as much as fits. */
export function loadMore(world: World, v: Vehicle, stop: Stop): void {
  if (v.mail) fill(world, v, v.mail, stop);
  if (v.cargo === 'passengers') {
    // Passengers from before they had a destination ride on until they are dropped off.
    if (v.load > 0 && !v.riders) return;
    const local = board(world, v, stop, callTile(world, stop, v));
    if (local > 0) recordTownCargo(world, stop.towns, 'passengers', local, false);
    return;
  }
  fill(world, v, v, stop);
}

/** Loads waiting cargo into a hold. */
function fill(world: World, v: Vehicle, hold: Hold, stop: Stop): void {
  // Only pick up cargo that another stop on the route will take; otherwise it
  // would ride around for ever (e.g. coal loaded at the power station).
  const deliverable = v.orders.some((o) => {
    const other = world.stops.get(o.stopId);
    return other !== undefined && other.id !== stop.id && stopAccepts(world, other, hold.cargo);
  });
  if (!deliverable) return;
  const waiting = stop.waiting[hold.cargo] ?? 0;
  const take = Math.min(hold.capacity - hold.load, waiting);
  if (take <= 0) return;
  if (hold.load === 0) {
    hold.loadFrom = callTile(world, stop, v);
    hold.loadTick = world.tick;
  }
  hold.load += take;
  stop.waiting[hold.cargo] = waiting - take;
  recordTownCargo(world, stop.towns, hold.cargo, take, false);
}
