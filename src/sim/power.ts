/**
 * Electricity (GDD 4.4): coal delivered to a power station becomes power for
 * the towns the player has joined to it with power lines.
 *
 * Lines run from tile to tile like roads (`world.power` holds the directions)
 * but above everything else, so they may cross roads, track, water and woods.
 * They reach the stations and towns on or right beside their tiles.
 *
 * A grid supplies one town, the nearest. With a transformer station anywhere on
 * it, it supplies them all.
 */
import { deckOf } from './flyover.ts';
import data from '../data/power.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS, RoadOwner, dirBetween } from './constants.ts';
import type { World } from './world.ts';

export const POWER = data;
/** Set in `world.power`, beside the direction bits, where a transformer station stands. */
export const TRANSFORMER = 16;
export const hasTransformer = (state: { power: Uint8Array }, i: number): boolean => (state.power[i]! & TRANSFORMER) !== 0;
const DAYS_PER_MONTH = 30;
/** Houses and streets lie within this distance of the middle of a town. */
const LIGHT_REACH = 14;

export interface PowerPlan {
  ok: boolean;
  reason?: string;
  cost: number;
  /** Direction bits to add: [tile, bit]. */
  links: Array<[number, number]>;
}

/** A line along a path of neighbouring tiles. */
export function planPower(world: World, path: readonly number[]): PowerPlan {
  const { width } = world.map;
  const fail = (reason: string): PowerPlan => ({ ok: false, reason, cost: 0, links: [] });
  if (path.some((i) => i < 0 || i >= world.size)) return fail('Outside the map');
  if (path.length < 2) return fail('Drag from a power station to a town');
  const links: Array<[number, number]> = [];
  for (let k = 1; k < path.length; k++) {
    const [a, b] = [path[k - 1]!, path[k]!];
    const bit = dirBetween(width, a, b);
    if (bit === 0) return fail('The line must be unbroken');
    if ((world.power[a]! & bit) !== 0) continue;
    links.push([a, bit], [b, dirBetween(width, b, a)]);
  }
  if (links.length === 0) return fail('The power line is already there');
  const fresh = new Set(path.filter((i) => world.power[i] === 0));
  return { ok: true, cost: fresh.size * data.linePerTile, links };
}

/** Why no transformer station can stand on a tile, or null. */
export function transformerProblem(world: World, i: number): string | null {
  if (i < 0 || i >= world.size) return 'Outside the map';
  if (hasTransformer(world, i)) return 'There is a transformer station already';
  if (world.power[i] === 0) return 'Tap a power line to put a transformer station on it';
  if (world.map.water[i] !== WaterKind.None) return 'Cannot build on water';
  if (world.map.occupant[i] !== Occupant.None || world.roads[i] !== 0 || world.rails[i] !== 0 || world.depotAt[i]! >= 0 || deckOf(world, i) !== 0) {
    return 'Something is in the way: choose open land below the line';
  }
  return null;
}

/** Takes the line off a tile, and the ends that led to it off its neighbours. */
export function cutPower(world: World, i: number): void {
  const { width, height } = world.map;
  const x = i % width;
  const y = (i - x) / width;
  for (const d of DIRS) {
    if ((world.power[i]! & d.bit) === 0) continue;
    const [nx, ny] = [x + d.dx, y + d.dy];
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    const n = ny * width + nx;
    world.power[n] = world.power[n]! & ~d.opposite;
    world.dirty.add(n);
  }
  world.power[i] = 0;
  world.dirty.add(i);
}

/** Lines that hang together, with the working power stations and the towns they reach. */
export interface Grid {
  tiles: number[];
  stations: number[];
  /** The towns that get power. */
  towns: number[];
  /** Towns on the grid that need a transformer station first. */
  waiting: number[];
}

export function powerGrids(world: World): Grid[] {
  const { map, power } = world;
  const { width, height } = map;
  const seen = new Set<number>();
  const grids: Grid[] = [];
  for (let start = 0; start < world.size; start++) {
    if (power[start] === 0 || seen.has(start)) continue;
    const tiles = [start];
    seen.add(start);
    const stations = new Set<number>();
    const all = new Set<number>();
    for (let q = 0; q < tiles.length; q++) {
      const i = tiles[q]!;
      const x = i % width;
      const y = (i - x) / width;
      reach(world, i, stations, all);
      for (const d of DIRS) {
        const [nx, ny] = [x + d.dx, y + d.dy];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const n = ny * width + nx;
        reach(world, n, stations, all);
        if ((power[i]! & d.bit) === 0 || seen.has(n)) continue;
        seen.add(n);
        tiles.push(n);
      }
    }
    const sorted = (s: Set<number>): number[] => [...s].sort((a, b) => a - b);
    const towns = suppliedTowns(world, tiles, all);
    grids.push({ tiles, stations: sorted(stations), towns: sorted(towns), waiting: sorted(all).filter((id) => !towns.has(id)) });
  }
  return grids;
}

/** All towns on a grid with a transformer station; otherwise only the nearest to a power station along the line. */
function suppliedTowns(world: World, tiles: readonly number[], all: Set<number>): Set<number> {
  if (all.size < 2 || tiles.some((i) => hasTransformer(world, i))) return all;
  const { width, height } = world.map;
  const around = (i: number, wires: boolean): number[] => {
    const x = i % width;
    const y = (i - x) / width;
    return DIRS.filter((d) => (!wires || (world.power[i]! & d.bit) !== 0) && x + d.dx >= 0 && y + d.dy >= 0 && x + d.dx < width && y + d.dy < height).map(
      (d) => (y + d.dy) * width + x + d.dx,
    );
  };
  const touches = (i: number): { stations: Set<number>; towns: Set<number> } => {
    const found = { stations: new Set<number>(), towns: new Set<number>() };
    for (const n of [i, ...around(i, false)]) reach(world, n, found.stations, found.towns);
    return found;
  };
  const queue = tiles.filter((i) => touches(i).stations.size > 0).sort((a, b) => a - b);
  if (queue.length === 0) return all; // nothing is sold anyway
  const seen = new Set(queue);
  for (let q = 0; q < queue.length; q++) {
    const towns = [...touches(queue[q]!).towns];
    if (towns.length > 0) return new Set([Math.min(...towns)]);
    for (const n of around(queue[q]!, true)) {
      if (seen.has(n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return all;
}

function reach(world: World, i: number, stations: Set<number>, towns: Set<number>): void {
  const { occupant, occupantId, industries } = world.map;
  const id = occupantId[i]!;
  if (occupant[i] === Occupant.Town) towns.add(id);
  else if (occupant[i] === Occupant.Industry && industries[id]?.type === 'power_station' && !world.industryStats[id]!.closed) stations.add(id);
}

/** Tons of coal a town burns in a month when it has all the power it wants. */
export function powerDemand(world: World, townId: number): number {
  return world.map.towns[townId]!.population * data.coalPerPersonPerMonth;
}

/** Money for each ton of coal turned into power, with the difficulty and the state of the economy. */
export function powerPrice(world: World): number {
  return data.pricePerTon * world.rules.payment * world.modifiers.payment;
}

/** One day of power: stations burn coal for the towns on their grid. */
export function powerDaily(world: World): void {
  const wanted = new Map<number, number>();
  const waiting = new Set<number>();
  for (const grid of powerGrids(world)) {
    for (const id of grid.waiting) waiting.add(id);
    const burning = grid.stations.filter((id) => {
      const s = world.industryStats[id]!;
      return s.stock > 0 && !(s.strikeMonths > 0 && !s.strikeWarned);
    });
    let supply = burning.reduce((sum, id) => sum + world.industryStats[id]!.stock, 0);
    // A town on two grids takes from the second only what the first could not give.
    const demand = grid.towns.map((id) => wanted.get(id) ?? powerDemand(world, id) / DAYS_PER_MONTH);
    const total = demand.reduce((a, b) => a + b, 0);
    if (total <= 0) continue;
    const share = Math.min(1, supply / total);
    grid.towns.forEach((id, k) => {
      const got = demand[k]! * share;
      wanted.set(id, demand[k]! - got);
      world.townStats[id]!.powerThisMonth += got;
    });
    supply = total * share;
    world.powerSold += supply;
    // Every station burns its part of what is there.
    const stock = burning.reduce((sum, id) => sum + world.industryStats[id]!.stock, 0);
    for (const id of burning) {
      const s = world.industryStats[id]!;
      const burnt = stock > 0 ? (supply * s.stock) / stock : 0;
      s.stock = Math.max(0, s.stock - burnt);
      if (s.stock < 1e-6) s.stock = 0;
      s.powerThisMonth += burnt;
    }
  }
  world.townStats.forEach((s, id) => {
    const left = wanted.get(id);
    const got = left !== undefined && left < (powerDemand(world, id) / DAYS_PER_MONTH) * 0.999;
    s.darkDays = got ? 0 : s.darkDays + 1;
    if (got !== s.powered && (got || s.darkDays >= data.darkAfterDays)) switchLights(world, id, got, waiting.has(id));
  });
}

function switchLights(world: World, id: number, on: boolean, waiting: boolean): void {
  const { map } = world;
  const town = map.towns[id]!;
  const s = world.townStats[id]!;
  s.powered = on;
  const at = town.y * map.width + town.x;
  if (!on && waiting) world.addNews(`The lights are out in ${town.name}: a line to more than one town needs a transformer station`, 'bad', at);
  else if (!on) world.addNews(`The lights are out in ${town.name}: no power is coming through`, 'bad', at, true);
  else world.addNews(s.electrified ? `${town.name} has power again` : `${town.name} has electric light!`, 'good', at, s.electrified);
  if (on) s.electrified = true;
  // Lit windows and street lamps.
  for (let y = Math.max(0, town.y - LIGHT_REACH); y <= Math.min(map.height - 1, town.y + LIGHT_REACH); y++) {
    for (let x = Math.max(0, town.x - LIGHT_REACH); x <= Math.min(map.width - 1, town.x + LIGHT_REACH); x++) {
      const i = y * map.width + x;
      if (map.occupant[i] === Occupant.Town || world.roadOwner[i] === RoadOwner.Town) world.dirty.add(i);
    }
  }
}

/** Month end: the towns pay for the power they used. */
export function powerMonthly(world: World): void {
  const paid = Math.round(world.powerSold * powerPrice(world));
  world.powerSold = 0;
  if (paid > 0) world.finance.earn(paid, 'power');
  // Shown at the power stations, each with its own part.
  for (const ind of world.map.industries) {
    const amount = Math.round(world.industryStats[ind.id]!.powerThisMonth * powerPrice(world));
    if (amount > 0) world.deliveries.push({ tile: ind.y * world.map.width + ind.x, amount, tick: world.tick });
  }
  for (const s of world.townStats) {
    s.powerLastMonth = s.powerThisMonth;
    s.powerThisMonth = 0;
  }
  for (const s of world.industryStats) {
    s.powerLastMonth = s.powerThisMonth;
    s.powerThisMonth = 0;
  }
}
