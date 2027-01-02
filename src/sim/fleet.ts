/** Copying and replacing vehicles, and vehicles that share a route (GDD 5.2 and 5.3). */
import economy from '../data/economy.json' with { type: 'json' };
import { TICKS_PER_DAY } from './constants.ts';
import advice from '../data/advice.json' with { type: 'json' };
import { DEPOT_CAPACITY, vehicleAgeYears } from './events.ts';
import events from '../data/events.json' with { type: 'json' };
import { isElectric, routeWired } from './electric.ts';
import { findPathToAny } from './pathfinding.ts';
import { LOCOS, LOCO_IDS, nextMailVans, nextSteel, trainPrice, wagonChangeCost } from './trains.ts';
import { trimRiders } from './travel.ts';
import type { LocoId, Vehicle } from './types.ts';
import { MODELS, stopKindFor, type RoadModelId } from './vehicles.ts';
import { berthOf, seaPath } from './water.ts';
import type { World } from './world.ts';

/** Days between copies leaving the depot. */
export const COPY_GAP_TICKS = economy.copyGapDays * TICKS_PER_DAY;

/** What a vehicle can be replaced with: a road vehicle model or a locomotive. */
export type Replacement = RoadModelId | LocoId;

export const isLoco = (r: Replacement): r is LocoId => r in LOCOS;
export const replacementName = (r: Replacement): string => (isLoco(r) ? LOCOS[r].name : MODELS[r].name);
/** What the vehicle is now, in the same terms. */
export const kindOf = (v: Vehicle): Replacement => (v.model === 'train' ? v.loco : v.model);

/** All vehicles that carry the same cargo between the same stops, this one included. */
export function onSameRoute(world: World, v: Vehicle): Vehicle[] {
  if (v.orders.length < 2) return [v];
  return world.vehicles.filter(
    (o) =>
      o === v ||
      (o.cargo === v.cargo &&
        stopKindFor(o.model) === stopKindFor(v.model) &&
        o.orders.length === v.orders.length &&
        o.orders.every((a, k) => a.stopId === v.orders[k]!.stopId && a.fullLoad === v.orders[k]!.fullLoad)),
  );
}

/** What one copy of a vehicle costs, with the wagons it has or is about to get. */
export function copyPrice(world: World, v: Vehicle): number {
  return v.model === 'train' ? trainPrice(v.pendingCargo ?? v.cargo, v.pendingWagons, v.loco, nextMailVans(v), world.steelWagons) : MODELS[v.model].price;
}

/** Depots where copies can start: its own first, then others it can be reached from, the nearest first. Each comes as often as it has room. */
export function roomForCopies(world: World, v: Vehicle): number[] {
  const own = world.depots.get(v.depotId);
  if (!own) return [];
  const straight = (to: number): number[] => {
    const { width } = world.map;
    return new Array<number>(Math.round(Math.hypot((to % width) - (own.tile % width), Math.floor(to / width) - Math.floor(own.tile / width))));
  };
  const reach = (to: number): number[] | null =>
    own.kind === 'air' ? straight(to) : own.kind === 'ship'
      ? seaPath(world, berthOf(world, own.tile), berthOf(world, to))
      : findPathToAny(own.kind === 'rail' ? world.rails : world.roads, world.map.width, world.map.height, own.tile, new Set([to]));
  const others = [...world.depots.values()]
    .filter((d) => d !== own && d.kind === own.kind && d.owner === own.owner)
    .map((d) => ({ d, path: reach(d.tile) }))
    .filter((x) => x.path !== null)
    .sort((a, b) => a.path!.length - b.path!.length || a.d.id - b.d.id);
  return [own, ...others.map((x) => x.d)].flatMap((d) => new Array<number>(Math.max(0, DEPOT_CAPACITY - world.vehiclesIn(d.id).length)).fill(d.id));
}

/** What a vehicle can become today: the newer models that carry the same cargo, and a new one of its own kind. */
export function replacements(world: World, v: Vehicle): Replacement[] {
  if (v.model === 'train') return LOCO_IDS.filter((l) => world.isAvailable(l) && LOCOS[l].fromYear >= LOCOS[v.loco].fromYear);
  const now = MODELS[v.model];
  return (Object.keys(MODELS) as RoadModelId[]).filter((m) => {
    const info = MODELS[m];
    return world.isAvailable(m) && info.stop === now.stop && info.cargo.includes(v.cargo) && (m === v.model || info.fromYear > now.fromYear);
  });
}

/** What it costs to give a train the same wagons of steel. */
const steelCost = (v: Vehicle): number => wagonChangeCost(v, v.pendingWagons, v.pendingCargo ?? v.cargo, nextMailVans(v), true);

/** Orders what the list suggests for one vehicle. */
export function orderNew(world: World, { v, to }: Worn): boolean {
  return (to === 'wagons' ? world.changeWagons(v.id, v.pendingWagons, undefined, undefined, true) : world.replaceVehicle(v.id, to)).ok;
}

export interface Worn {
  v: Vehicle;
  /** Past its life, close to it, or outdone by a newer model. */
  why: 'old' | 'soon' | 'newer' | 'wagons';
  years: number;
  /** The new model, or steel wagons for a train. */
  to: Replacement | 'wagons';
  cost: number;
}

/** The player's vehicles that are due for replacement, the most pressing first, and what would take their place. */
export function dueForReplacement(world: World): Worn[] {
  const out: Worn[] = [];
  for (const v of world.vehicles) {
    if (v.owner || v.replaceWith !== undefined || !world.depots.has(v.depotId)) continue;
    const years = Math.floor(vehicleAgeYears(world, v));
    // The newest model; an electric locomotive only where it finds its wires.
    const to = replacements(world, v).filter((r) => !isLoco(r) || !isElectric(r) || isElectric(v.loco) || (v.orders.length > 1 && routeWired(world, v))).pop();
    if (to === undefined) continue;
    const why = years >= events.reliability.lifespanYears ? 'old' : years >= advice.replaceSoonYears ? 'soon' : to !== kindOf(v) && years >= advice.newerAfterYears ? 'newer' : null;
    if (why) out.push({ v, why, years, to, cost: replacementCost(v, to) });
    else if (v.model === 'train' && world.steelWagons && !nextSteel(v)) out.push({ v, why: 'wagons', years, to: 'wagons', cost: steelCost(v) });
  }
  const rank = { old: 0, soon: 1, newer: 2, wagons: 3 };
  return out.sort((a, b) => rank[a.why] - rank[b.why] || b.years - a.years || a.v.id - b.v.id);
}

/** As many of them as there is money for, from the top, after paying for those already ordered. */
export function affordable(world: World, list: readonly Worn[]): Worn[] {
  let sum = world.vehicles.reduce((n, v) => n + (!v.owner && v.replaceWith !== undefined ? replacementCost(v, v.replaceWith) : 0) + (v.pendingSteel ? Math.max(0, steelCost(v)) : 0), 0);
  return list.filter((w) => world.finance.canAfford(sum + w.cost) && ((sum += w.cost), true));
}

/** Price of a replacement: the new vehicle, less a part of what the old one cost. The wagons stay on a train. */
export function replacementCost(v: Vehicle, to: Replacement): number {
  const [fresh, old] = isLoco(to) ? [LOCOS[to].price, LOCOS[v.loco].price] : [MODELS[to].price, v.price];
  return fresh - Math.round(old * economy.tradeInFraction);
}

/** Swaps a vehicle that stands in its depot for the one that was ordered. */
export function applyReplacement(world: World, v: Vehicle): void {
  const to = v.replaceWith;
  if (to === undefined) return;
  delete v.replaceWith;
  const cost = replacementCost(v, to);
  if (!world.finance.canAfford(cost)) {
    if (!v.owner) world.addNews(`Not enough money to replace ${v.name}`, 'bad', v.tile);
    return;
  }
  world.finance.spend('purchases', cost);
  if (isLoco(to)) {
    v.price += LOCOS[to].price - LOCOS[v.loco].price;
    v.loco = to;
  } else {
    if (to !== v.model) v.name = world.freeName(MODELS[to].name);
    v.model = to;
    v.price = MODELS[to].price;
    v.capacity = MODELS[to].capacity;
    if (v.mail) v.mail.capacity = MODELS[to].mail ?? 0;
    v.load = Math.min(v.load, v.capacity);
    trimRiders(v);
  }
  v.builtDay = world.day;
  v.reliability = 1;
  v.breakdowns = 0;
}
