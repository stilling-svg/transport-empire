/**
 * Why a vehicle earns too little (GDD 5.3). Every vehicle keeps a small log of
 * how its days go; when it loses money, the log says what to change.
 */
import advice from '../data/advice.json' with { type: 'json' };
import { cargoInfo } from './cargo.ts';
import { stopAccepts, stopSupplies } from './economy.ts';
import type { Stop, Vehicle, VehicleLog } from './types.ts';
import type { World } from './world.ts';

export const newLog = (): VehicleLog => ({ days: 0, full: 0, blocked: 0, broken: 0, legs: 0, empty: 0, filled: 0, deliveries: 0, pace: 0, distance: 0 });

const logOf = (v: Vehicle): VehicleLog => (v.log ??= newLog());

/** Once a day: what every vehicle is doing. */
export function dailyLogs(world: World): void {
  for (const v of world.vehicles) {
    if (v.state === 'idle' || v.state === 'servicing') continue;
    const log = logOf(v);
    log.days++;
    if (v.brokenTicks > 0) log.broken++;
    else if (v.state === 'loading' && v.orders[v.orderIndex]?.fullLoad && v.load < v.capacity) log.full++;
    else if (v.state === 'lost') log.blocked++;
  }
}

/** A vehicle leaves a stop, with cargo or without. */
export function logDeparture(v: Vehicle): void {
  const log = logOf(v);
  log.legs++;
  if (v.load === 0) log.empty++;
  else log.filled += v.load / v.capacity;
}

/** A delivery: the share of the full price it got, and over how many tiles. */
export function logDelivery(v: Vehicle, pace: number, distance: number): void {
  const log = logOf(v);
  log.deliveries++;
  log.pace += pace;
  log.distance += distance;
}

/** New Year: last year's log is kept beside the new one. */
export function rollLogs(world: World): void {
  for (const v of world.vehicles) {
    if (v.log) v.lastLog = v.log;
    v.log = newLog();
  }
}

function recentLog(v: Vehicle): VehicleLog {
  const out = newLog();
  for (const l of [v.log, v.lastLog]) if (l) for (const k of Object.keys(out) as (keyof VehicleLog)[]) out[k] += l[k];
  return out;
}

/** Whether a vehicle has cost more than it earned, over the time its log covers. */
export function losesMoney(v: Vehicle): boolean {
  return recentLog(v).days >= advice.minDays && v.profitThisYear + v.profitLastYear < 0;
}

/** What is wrong with a route or with how it is run, the most important first; empty if all is well. */
export function routeAdvice(world: World, v: Vehicle): string[] {
  if (v.orders.length < 2) return [];
  const cargo = cargoInfo(v.cargo).name.toLowerCase();
  const stops = v.orders.map((o) => world.stops.get(o.stopId)).filter((s): s is Stop => s !== undefined);
  const sources = stops.filter((s) => stopSupplies(world, s).includes(v.cargo));
  if (sources.length === 0) return [`No stop on the route supplies ${cargo}`];
  if (!sources.some((a) => stops.some((b) => b !== a && stopAccepts(world, b, v.cargo)))) return [`No other stop on the route buys ${cargo}`];
  if (!losesMoney(v)) return [];

  const log = recentLog(v);
  const out: string[] = [];
  const share = (n: number, of: number): number => (of > 0 ? n / of : 0);
  const percent = (x: number): string => `${Math.round(x * 100)} %`;
  if (share(log.full, log.days) > advice.waitShare) out.push(`Waits for a full load ${percent(share(log.full, log.days))} of the time: too little ${cargo} for this many vehicles`);
  if (share(log.blocked, log.days) > advice.blockedShare) {
    out.push(`${v.model === 'train' ? 'Waits for free track' : 'Finds no way or no room at the stops'} ${percent(share(log.blocked, log.days))} of the time${v.model === 'train' ? ': add a passing track, signals or a bridge' : ''}`);
  }
  const loaded = log.legs - log.empty;
  if (loaded > 0 && log.filled / loaded < advice.lowFill) out.push(`Only ${percent(log.filled / loaded)} full on average: fewer vehicles or a full load would help`);
  if (log.deliveries > 0 && log.pace / log.deliveries < advice.lowPace) out.push(`Arrives late: gets ${percent(log.pace / log.deliveries)} of the full price`);
  if (log.deliveries > 0 && log.distance / log.deliveries < advice.shortTrip) out.push(`Short trips of ${Math.round(log.distance / log.deliveries)} tiles: longer ones pay more`);
  if (share(log.broken, log.days) > advice.brokenShare) out.push('Often broken down: replace it with a new one');
  if (share(log.empty, log.legs) > advice.emptyShare) out.push(`Runs empty on ${percent(share(log.empty, log.legs))} of its trips`);
  if (out.length === 0) out.push('Earns less than it costs to run');
  return out.slice(0, advice.most);
}
