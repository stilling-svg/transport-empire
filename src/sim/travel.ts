/**
 * Passengers with a destination (GDD 4.5). Everybody who turns up at a stop
 * wants to go to one of the towns the company can take them to from there, and
 * only boards a vehicle that brings them closer. They change where two routes
 * call at the same station, so buses can collect people for the train.
 *
 * A stop keeps count of who waits for what (`bound`), a vehicle of who is on
 * board (`riders`). `waiting.passengers` and `load` are always their sums.
 */
import data from '../data/travel.json' with { type: 'json' };
import economy from '../data/economy.json' with { type: 'json' };
import type { Stop, Travellers, Vehicle } from './types.ts';
import type { World } from './world.ts';

interface Net {
  key: number;
  /** For each stop, the stops that can be reached without a change. */
  near: Map<number, Set<number>>;
  /** For each destination, how many rides it takes from every stop. */
  rides: Map<number, Map<number, number>>;
}
const memory = new WeakMap<World, Net>();

/** The routes of all passenger vehicles; worked out again when something has changed. */
function net(world: World): Net {
  let key = 17;
  const mix = (n: number): void => {
    key = (Math.imul(key, 31) + n) | 0;
  };
  for (const v of world.vehicles) {
    if (v.cargo !== 'passengers') continue;
    mix(-7);
    for (const o of v.orders) mix(o.stopId);
  }
  for (const s of world.stops.values()) mix(s.id + 1);
  const old = memory.get(world);
  if (old?.key === key) return old;
  const near: Net['near'] = new Map();
  for (const v of world.vehicles) {
    if (v.cargo !== 'passengers') continue;
    const calls = [...new Set(v.orders.map((o) => o.stopId))].filter((id) => world.stops.has(id));
    if (calls.length < 2) continue;
    for (const a of calls) {
      let set = near.get(a);
      if (!set) near.set(a, (set = new Set()));
      for (const b of calls) if (b !== a) set.add(b);
    }
  }
  const fresh: Net = { key, near, rides: new Map() };
  memory.set(world, fresh);
  return fresh;
}

/** How many rides it takes to a stop from each stop that is not too far away. */
function ridesTo(world: World, to: number): Map<number, number> {
  const n = net(world);
  let out = n.rides.get(to);
  if (out) return out;
  out = new Map([[to, 0]]);
  for (const [at, rides] of out) {
    if (rides >= data.maxLegs) continue;
    for (const next of n.near.get(at) ?? []) if (!out.has(next)) out.set(next, rides + 1);
  }
  n.rides.set(to, out);
  return out;
}

/** Rides from one stop to another, or null if there is no way. */
export function rides(world: World, from: number, to: number): number | null {
  return ridesTo(world, to).get(from) ?? null;
}

/** The towns people can go to from a stop, each with the stations there that take the fewest rides. */
export function townsFrom(world: World, stop: Stop): Map<number, number[]> {
  const best = new Map<number, { rides: number; stops: number[] }>();
  // Everything that can be reached is also a place this stop can be reached from.
  for (const [id, n] of ridesTo(world, stop.id)) {
    if (n === 0) continue;
    for (const town of world.stops.get(id)?.towns ?? []) {
      if (stop.towns.includes(town)) continue;
      const b = best.get(town);
      if (!b || n < b.rides) best.set(town, { rides: n, stops: [id] });
      else if (n === b.rides) b.stops.push(id);
    }
  }
  return new Map([...best].sort((a, b) => a[0] - b[0]).map(([town, b]) => [town, b.stops.sort((x, y) => x - y)]));
}

/** More towns to choose from tempt more people to travel. */
export function travelFactor(towns: number): number {
  return towns === 0 ? 0 : 1 + Math.min(data.mostBonus, (towns - 1) * data.moreTownsBonus);
}

const add = (list: Travellers[], to: number, home: number, n: number): void => {
  const old = list.find((g) => g.to === to && g.home === home);
  if (old) old.n += n;
  else list.push({ to, home, n });
};
const total = (list: ReadonlyArray<{ n: number }>): number => list.reduce((sum, g) => sum + g.n, 0);

/** People from a town come to a stop and choose where to go. Returns how many there was room for. */
export function addTravellers(world: World, stop: Stop, home: number, amount: number): number {
  settle(world, stop);
  const towns = [...townsFrom(world, stop)];
  const now = stop.waiting.passengers ?? 0;
  let left = Math.min(amount, Math.max(0, economy.maxWaitingPerCargo - now));
  if (towns.length === 0 || left <= 0) return 0;
  const came = left;
  const people = towns.map(([id]) => world.map.towns[id]!.population);
  const all = people.reduce((a, b) => a + b, 0);
  stop.bound ??= [];
  while (left > 0) {
    // Bigger towns draw more people; small groups travel together.
    const n = Math.min(left, data.clump);
    let pick = world.travelRng.next() * all;
    let k = 0;
    while (k < towns.length - 1 && (pick -= people[k]!) >= 0) k++;
    const stops = towns[k]![1];
    add(stop.bound, stops[stops.length > 1 ? world.travelRng.int(0, stops.length - 1) : 0]!, home, n);
    left -= n;
  }
  stop.waiting.passengers = now + came;
  return came;
}

/** Puts the count of who waits for what in order: nobody waits for a place that cannot be reached. */
export function settle(world: World, stop: Stop): void {
  const waiting = stop.waiting.passengers ?? 0;
  if (waiting === 0 && !stop.bound) return;
  const bound = (stop.bound ?? []).filter((g) => g.n > 0 && g.to !== stop.id && world.stops.has(g.to) && rides(world, stop.id, g.to) !== null);
  // Games from before there were destinations, and stations taken apart again.
  const extra = Math.floor(waiting - total(stop.bound ?? []));
  stop.bound = bound;
  stop.waiting.passengers = total(bound);
  if (extra > 0) addTravellers(world, stop, stop.towns[0] ?? -1, extra);
}

/** Where travellers bound for `to` get off this vehicle when they board at `stop`, or -1 if it does not help them. */
function getOff(world: World, v: Vehicle, stop: Stop, to: number): number {
  const now = rides(world, stop.id, to);
  if (now === null) return -1;
  for (let k = 1; k < v.orders.length; k++) {
    const id = v.orders[(v.orderIndex + k) % v.orders.length]!.stopId;
    if (id === stop.id) break;
    const then = rides(world, id, to);
    if (then !== null && then < now) return id;
  }
  // Orders that call here twice: whatever comes later is reached on another visit.
  return -1;
}

/** Lets people board, everybody in proportion if there is not room for all. Returns those from the towns around. */
export function board(world: World, v: Vehicle, stop: Stop, from: number): number {
  settle(world, stop);
  const free = v.capacity - v.load;
  const groups = (stop.bound ?? []).map((g) => ({ g, off: getOff(world, v, stop, g.to) })).filter((x) => x.off >= 0);
  const want = total(groups.map((x) => x.g));
  const take = Math.min(free, want);
  if (take <= 0) return 0;
  const share = groups.map((x) => Math.floor((x.g.n * take) / want));
  let rest = take - share.reduce((a, b) => a + b, 0);
  let local = 0;
  v.riders ??= [];
  groups.forEach(({ g, off }, k) => {
    const more = Math.min(rest, g.n - share[k]!);
    rest -= more;
    const n = share[k]! + more;
    if (n <= 0) return;
    g.n -= n;
    v.riders!.push({ to: g.to, home: g.home, off, n, from, tick: world.tick });
    if (stop.towns.includes(g.home)) local += n;
  });
  if (v.load === 0) {
    v.loadFrom = from;
    v.loadTick = world.tick;
  }
  v.load += take;
  stop.bound = stop.bound!.filter((g) => g.n > 0);
  stop.waiting.passengers = total(stop.bound);
  return local;
}

/** Travellers who get off at a stop. */
export interface Alighted {
  home: number;
  n: number;
  from: number;
  tick: number;
  /** At the end of their journey; otherwise they change here. */
  arrived: boolean;
  /** The station they are bound for (gone = -1). */
  to: number;
}

/** Everybody who wants to get off here, or has to because the route has changed. Those who change wait at the stop. */
export function alight(world: World, v: Vehicle, stop: Stop): Alighted[] {
  if (!v.riders) return [];
  const out: Alighted[] = [];
  const calls = new Set(v.orders.map((o) => o.stopId));
  v.riders = v.riders.filter((r) => {
    if (r.off !== stop.id && calls.has(r.off)) return true;
    const arrived = r.to === stop.id;
    out.push({ home: r.home, n: r.n, from: r.from, tick: r.tick, arrived, to: world.stops.has(r.to) ? r.to : -1 });
    if (!arrived && rides(world, stop.id, r.to) !== null) {
      settle(world, stop);
      stop.bound ??= [];
      add(stop.bound, r.to, r.home, r.n);
      stop.waiting.passengers = (stop.waiting.passengers ?? 0) + r.n;
    }
    return false;
  });
  v.load = total(v.riders);
  return out;
}

/** After the capacity or the cargo of a vehicle has changed: as many riders as it has load. */
export function trimRiders(v: Vehicle): void {
  if (!v.riders) return;
  let left = v.cargo === 'passengers' ? v.load : 0;
  v.riders = v.riders.filter((r) => {
    r.n = Math.min(r.n, left);
    left -= r.n;
    return r.n > 0;
  });
}

/** Points everybody bound for stations that became part of another one to that one. */
export function redirect(world: World, gone: ReadonlySet<number>, to: number): void {
  for (const s of world.stops.values()) {
    if (!s.bound) continue;
    const bound: Travellers[] = [];
    for (const g of s.bound) add(bound, gone.has(g.to) ? to : g.to, g.home, g.n);
    s.bound = bound;
  }
  for (const v of world.vehicles) {
    for (const r of v.riders ?? []) {
      if (gone.has(r.to)) r.to = to;
      if (gone.has(r.off)) r.off = to;
    }
  }
}

/** Who waits at a stop or sits in a vehicle, by town: for the panels. */
export function byTown(world: World, list: ReadonlyArray<{ to: number; n: number }>): Array<{ name: string; n: number; stop: number }> {
  const out = new Map<string, { name: string; n: number; stop: number }>();
  for (const g of list) {
    const stop = world.stops.get(g.to);
    if (!stop) continue;
    const name = stop.towns.length > 0 ? stop.towns.map((t) => world.map.towns[t]!.name).join('/') : stop.name;
    const old = out.get(name);
    if (old) old.n += g.n;
    else out.set(name, { name, n: g.n, stop: g.to });
  }
  return [...out.values()].sort((a, b) => b.n - a.n);
}

/** The station where people have to change on the way between two stops, or null if they can stay on. */
export function changeAt(world: World, from: number, to: number): Stop | null {
  const now = rides(world, from, to);
  if (now === null || now < 2) return null;
  const next = [...(net(world).near.get(from) ?? [])].sort((a, b) => a - b).find((id) => rides(world, id, to) === now - 1);
  return next === undefined ? null : (world.stops.get(next) ?? null);
}
