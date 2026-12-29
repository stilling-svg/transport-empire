/**
 * Planes (GDD 5.5): they fly straight from airport to airport, over hills and
 * water. A runway takes one plane at a time; those in the air go first and
 * circle until there is room. On the ground they roll between the hangar, the
 * stands and the runway (taxi.ts). Storms and snow delay the start. A plane never
 * breaks down in the air: what is wrong is put right before the next start.
 */
import { TICKS_PER_DAY } from './constants.ts';
import { PLANES, airportsOf, hangarTile, pointAt, runwayDir, terminalTiles } from './airports.ts';
import { HANGAR, ride, type Ride } from './taxi.ts';
import type { Airport, Flight, Stop, Vehicle } from './types.ts';
import { arrive, enterDepot, planToTarget, targetStop, tilesPerDay, type RoadModelId } from './vehicles.ts';
import { weatherAt } from './weather.ts';
import type { World } from './world.ts';

/** Tiles a plane flies in a tick. */
export const pace = (v: Vehicle): number => tilesPerDay(v.model as RoadModelId) / TICKS_PER_DAY;
/** The ride a plane is on while it is on the runway: up, down or across. */
export function rideOf(v: Vehicle): Ride {
  const f = v.flight!;
  const kind = f.phase === 'takeoff' ? 'takeoff' : f.phase === 'landing' ? 'landing' : 'cross';
  return ride(kind, f.from ?? f.stand, f.stand, f.way, pace(v));
}
/** Ticks for one circle in front of the runway. */
export const circleTicks = (v: Vehicle): number => Math.round((2 * Math.PI * PLANES.circle) / pace(v));

export const airborne = (f: Flight): boolean => f.phase === 'air' || f.phase === 'hold';
/** Whether nobody else may use the runway. */
export function onRunway(v: Vehicle): boolean {
  const f = v.flight!;
  return f.phase === 'takeoff' || ((f.phase === 'landing' || f.phase === 'cross') && f.ticks > rideOf(v).clear);
}
const rolling = (f: Flight): boolean => f.phase === 'takeoff' || f.phase === 'landing' || f.phase === 'cross';

const flights = (world: World, airport: number, test: (f: Flight) => boolean, except?: Vehicle): Vehicle[] =>
  world.vehicles.filter((o) => o !== except && o.flight !== undefined && o.flight.airport === airport && test(o.flight));

/** The first free stand, or -1. A plane that lands or waits to start has one as well. */
function freeStand(world: World, airport: number, way = 1): number {
  const taken = new Set(flights(world, airport, (f) => !airborne(f)).map((o) => o.flight!.stand));
  // The farthest from where it comes down, so that it need not roll back.
  for (let k = 0; k < PLANES.stands; k++) {
    const stand = way > 0 ? PLANES.stands - 1 - k : k;
    if (!taken.has(stand)) return stand;
  }
  return -1;
}

/** The airport to fly to for a stop: of two in one station the one with the fewest planes. */
function pick(world: World, v: Vehicle, stop: Stop): Airport | undefined {
  const list = airportsOf(world, stop);
  const at = list.find((p) => p.id === v.flight?.airport);
  if (at || list.length < 2) return at ?? list[0];
  const busy = (p: Airport): number => flights(world, p.id, (f) => f.phase !== 'hangar', v).length;
  return list.reduce((a, b) => (busy(b) < busy(a) ? b : a));
}

/** Puts a new plane into its hangar. */
export function newFlight(airport: number): Flight {
  return { phase: 'hangar', airport, stand: -1, ticks: 0, way: 1, x: 0, y: 0, toX: 0, toY: 0, gone: 0, far: 0, height: 0 };
}

function toHangar(world: World, v: Vehicle, f: Flight): void {
  Object.assign(f, { phase: 'hangar', stand: -1, ticks: 0 });
  v.tile = hangarTile(world, world.airports.get(f.airport)!);
}

function toStand(world: World, v: Vehicle, f: Flight, stand: number): void {
  Object.assign(f, { phase: 'stand', stand, ticks: 0 });
  v.tile = terminalTiles(world, world.airports.get(f.airport)!)[0]!;
}

/** Decides where a plane goes next, also in the middle of a flight. */
export function planFlight(world: World, v: Vehicle): void {
  const f = v.flight!;
  const home = world.airports.get(v.depotId);
  if (!v.goingToDepot && v.orders.length < 2) {
    if (f.phase === 'hangar' || !home) {
      v.state = 'idle';
      return;
    }
    v.goingToDepot = true; // nothing to do: home
  }
  v.orderIndex %= Math.max(1, v.orders.length);
  const stop = targetStop(world, v);
  const goal = v.goingToDepot ? home : stop && pick(world, v, stop);
  v.path = [v.tile];
  v.pathIndex = 0;
  v.progress = 0;
  if (!goal) {
    v.state = 'lost';
    v.waitTicks = TICKS_PER_DAY;
    return;
  }
  v.state = 'driving';
  f.to = goal.id;
  if (rolling(f)) return; // it decides again when it is up or down
  if (airborne(f)) {
    course(world, f, goal);
    return;
  }
  const here = f.airport === goal.id;
  if (here && v.goingToDepot && f.stand < 0) {
    toHangar(world, v, f);
    enterDepot(v);
    return;
  }
  if (here && !v.goingToDepot && f.stand >= 0) {
    toStand(world, v, f, f.stand);
    arrive(world, v);
    return;
  }
  if (f.phase === 'wait') {
    if (here) f.ticks = Math.min(0, f.ticks);
    return;
  }
  f.phase = 'wait';
  // Only a start has to wait for better weather, not a ride across the field.
  const { kind } = weatherAt(world.map, world.day);
  f.ticks = !here && (kind === 'storm' || kind === 'snow') ? PLANES.weatherDelayDays * TICKS_PER_DAY : 0;
  if (f.repair) v.brokenTicks = f.repair;
  delete f.repair;
}

/** Where planes leave or join the runway in the air when they roll `way`. */
function gate(p: Airport, way: number, out: boolean): { x: number; y: number } {
  const end = way > 0 === out ? PLANES.length - 1 : 0;
  const at = pointAt(p, end, 0);
  const [dx, dy] = runwayDir(p, way);
  const s = out ? PLANES.approach : -PLANES.approach;
  return { x: at.x + dx * s, y: at.y + dy * s };
}

const between = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Sets course from where the plane is in the air to the nearer end of a runway. */
function course(world: World, f: Flight, goal: Airport): void {
  const ways = [1, -1].map((way) => ({ way, p: gate(goal, way, false) }));
  const { way, p } = between(f, ways[1]!.p) < between(f, ways[0]!.p) ? ways[1]! : ways[0]!;
  Object.assign(f, { phase: 'air', airport: goal.id, stand: -1, ticks: 0, way, toX: p.x, toY: p.y, gone: 0, far: between(f, p) });
  // High enough for everything on the way.
  const { width, height, heights } = world.map;
  let top = 0;
  for (let k = 0; k <= Math.ceil(f.far); k++) {
    const t = f.far === 0 ? 0 : Math.min(1, k / f.far);
    const x = Math.floor(f.x + (p.x - f.x) * t);
    const y = Math.floor(f.y + (p.y - f.y) * t);
    if (x >= 0 && y >= 0 && x < width && y < height) top = Math.max(top, heights[y * width + x]!);
  }
  f.height = top + PLANES.clearance;
}

const runwayFree = (world: World, airport: number, v: Vehicle): boolean => !world.vehicles.some((o) => o !== v && o.flight?.airport === airport && onRunway(o));

/** Comes down if the runway and a stand are free and nobody has waited longer. */
function tryLanding(world: World, v: Vehicle, f: Flight): boolean {
  if (!runwayFree(world, f.airport, v)) return false;
  if (flights(world, f.airport, (o) => o.phase === 'hold', v).some((o) => f.phase === 'air' || o.flight!.ticks > f.ticks || (o.flight!.ticks === f.ticks && o.id < v.id))) return false;
  // Straight to the hangar if that is where it is going.
  const home = v.goingToDepot && f.airport === v.depotId;
  const stand = home ? HANGAR : freeStand(world, f.airport, f.way);
  if (stand < 0 && !home) return false;
  Object.assign(f, { phase: 'landing', stand });
  f.ticks = rideOf(v).ticks;
  return true;
}

/** One tick of a plane on its way. */
export function fly(world: World, v: Vehicle): void {
  const f = v.flight!;
  switch (f.phase) {
    case 'wait': {
      if (v.brokenTicks > 0) {
        v.brokenTicks--;
        return;
      }
      if (f.ticks > 0) {
        f.ticks--;
        return;
      }
      f.ticks--; // from here on it counts how long it has waited
      const from = world.airports.get(f.airport);
      const goal = world.airports.get(f.to ?? -1);
      if (!from || !goal) return planToTarget(world, v);
      // Whoever has waited longest goes first, but not one in the hangar without a stand to go to.
      const room = freeStand(world, f.airport) >= 0;
      if (flights(world, f.airport, (o) => o.phase === 'wait' && o.ticks < f.ticks - 1 && (o.stand >= 0 || o.to !== o.airport || room), v).some((o) => o.brokenTicks === 0)) return;
      // Those in the air come first.
      if (!runwayFree(world, f.airport, v) || (flights(world, f.airport, (o) => o.phase === 'hold').length > 0 && freeStand(world, f.airport) >= 0)) return;
      f.from = f.stand;
      if (from === goal) {
        // To the terminal, or to the hangar.
        const stand = v.goingToDepot ? HANGAR : freeStand(world, goal.id);
        if (stand < 0 && !v.goingToDepot) return;
        Object.assign(f, { phase: 'cross', stand });
        f.ticks = rideOf(v).ticks;
        return;
      }
      const to = pointAt(goal, 2.5, 0);
      // The way that gets it there first, with the ride to the start of the runway.
      const time = (way: number): number => ride('takeoff', f.stand, f.stand, way, pace(v)).ticks + between(gate(from, way, true), to) / pace(v);
      f.way = time(1) <= time(-1) ? 1 : -1;
      f.phase = 'takeoff';
      f.ticks = rideOf(v).ticks;
      return;
    }
    case 'takeoff': {
      if (--f.ticks > 0) return;
      delete f.from;
      const p = gate(world.airports.get(f.airport)!, f.way, true);
      f.x = p.x;
      f.y = p.y;
      const goal = world.airports.get(f.to ?? -1);
      if (goal) course(world, f, goal);
      else {
        f.phase = 'hold';
        planToTarget(world, v);
      }
      return;
    }
    case 'air': {
      if (!world.airports.has(f.airport)) return planToTarget(world, v);
      const step = Math.min(pace(v), f.far - f.gone);
      if (f.far > 0) {
        const left = f.far - f.gone;
        if (left > 0) {
          f.x += ((f.toX - f.x) * step) / left;
          f.y += ((f.toY - f.y) * step) / left;
        }
      }
      f.gone += step;
      const { width, height } = world.map;
      v.tile = Math.max(0, Math.min(height - 1, Math.floor(f.y))) * width + Math.max(0, Math.min(width - 1, Math.floor(f.x)));
      if (f.gone < f.far - 1e-6 || tryLanding(world, v, f)) return;
      f.phase = 'hold';
      f.ticks = 0;
      return;
    }
    case 'hold':
      if (!world.airports.has(f.airport)) return planToTarget(world, v);
      // It leaves the circle where that meets the way to the runway.
      if (f.ticks % circleTicks(v) !== 0 || !tryLanding(world, v, f)) f.ticks++;
      return;
    case 'cross':
    case 'landing': {
      if (--f.ticks > 0) return;
      delete f.from;
      if (f.stand < 0) toHangar(world, v, f);
      else toStand(world, v, f, f.stand);
      planToTarget(world, v); // unloads, goes to the hangar or flies on
      return;
    }
    default:
      planToTarget(world, v);
  }
}
