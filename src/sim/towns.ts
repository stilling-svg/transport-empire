/**
 * Towns: growth with new houses and streets (GDD 4.3) and reputation (GDD 6.4).
 *
 * A town grows a little every month, faster when its passengers or mail are
 * carried and when it gets food, planks, fuel, cars and electricity. More people need more houses:
 * houses are built next to the town's streets, and streets are extended when
 * there is no room, never right beside another road. Streets may cross track
 * and roads that are in the way, and the town carries on behind them. Towns
 * never build on anything else the player owns.
 */
import { hasTransformer } from './power.ts';
import costs from '../data/costs.json' with { type: 'json' };
import data from '../data/towns.json' with { type: 'json' };
import { Occupant, Terrain, WaterKind } from '../mapgen/types.ts';
import type { CargoId } from './cargo.ts';
import { DIRS, RoadOwner, dirBetween } from './constants.ts';
import { deckOf } from './flyover.ts';
import { planRoad } from './roads.ts';
import { exits } from './signals.ts';
import { stopCatchment } from './stations.ts';
import type { World } from './world.ts';

export const TOWN_RULES = data;
export const MIN_REPUTATION_FOR_STATIONS: number = data.reputation.minForStations;

export interface TownStats {
  /** 0–100; under 20 the town allows no new stations. */
  reputation: number;
  /** Passengers and mail picked up in the town. */
  pickedThisMonth: number;
  pickedLastMonth: number;
  /** Everything the player's own vehicles did for the town: only that counts for the reputation. */
  yoursThisMonth: number;
  yoursLastMonth: number;
  foodThisMonth: number;
  foodLastMonth: number;
  planksThisMonth: number;
  planksLastMonth: number;
  fuelThisMonth: number;
  fuelLastMonth: number;
  carsThisMonth: number;
  carsLastMonth: number;
  /** All cars the town ever got: they fill its streets. */
  carsTotal: number;
  /** Electricity, in tons of coal burnt for the town. */
  powerThisMonth: number;
  powerLastMonth: number;
  /** Whether the lights are on, and whether they ever were. */
  powered: boolean;
  electrified: boolean;
  /** Days in a row without any power. */
  darkDays: number;
  /** Growth last month as a fraction (0.003 = 0.3 %). */
  growthLastMonth: number;
  /** Fractional people not yet counted. */
  carry: number;
}

export function newTownStats(): TownStats {
  return {
    reputation: data.reputation.start,
    pickedThisMonth: 0,
    pickedLastMonth: 0,
    yoursThisMonth: 0,
    yoursLastMonth: 0,
    foodThisMonth: 0,
    foodLastMonth: 0,
    planksThisMonth: 0,
    planksLastMonth: 0,
    fuelThisMonth: 0,
    fuelLastMonth: 0,
    carsThisMonth: 0,
    carsLastMonth: 0,
    carsTotal: 0,
    powerThisMonth: 0,
    powerLastMonth: 0,
    powered: false,
    electrified: false,
    darkDays: 0,
    growthLastMonth: 0,
    carry: 0,
  };
}

/** Records cargo picked up from or delivered to the towns around a stop. */
export function recordTownCargo(world: World, towns: readonly number[], cargo: CargoId, amount: number, delivered: boolean): void {
  for (const id of towns) {
    const s = world.townStats[id];
    if (!s) continue;
    if (world.actor === 0 && (delivered || cargo === 'passengers' || cargo === 'mail')) s.yoursThisMonth += amount;
    if (cargo === 'passengers' || cargo === 'mail') s.pickedThisMonth += amount;
    else if (delivered && cargo === 'food') s.foodThisMonth += amount;
    else if (delivered && cargo === 'planks') s.planksThisMonth += amount;
    else if (delivered && cargo === 'fuel') s.fuelThisMonth += amount;
    else if (delivered && cargo === 'cars') {
      s.carsThisMonth += amount;
      s.carsTotal += amount;
    }
  }
}

/** Monthly growth rate of a town from last month's service. */
export function growthRate(s: TownStats): number {
  const g = data.growthPerMonth;
  return (
    g.base +
    (s.pickedLastMonth > 0 ? g.passengersOrMail : 0) +
    (s.foodLastMonth > 0 ? g.food : 0) +
    (s.planksLastMonth > 0 ? g.planks : 0) +
    (s.fuelLastMonth > 0 ? g.fuel : 0) +
    (s.carsLastMonth > 0 ? g.cars : 0) +
    (s.powerLastMonth > 0 ? g.power : 0)
  );
}

/** Lowers the reputation of towns near a tile where trees were felled. */
export function treesFelled(world: World, tile: number): void {
  if (world.actor > 0) return;
  const { width } = world.map;
  const x = tile % width;
  const y = (tile - x) / width;
  for (const town of world.map.towns) {
    if (Math.abs(town.x - x) + Math.abs(town.y - y) > data.reputation.treeCutRadius) continue;
    const s = world.townStats[town.id]!;
    s.reputation = Math.max(0, s.reputation - data.reputation.treeCut);
  }
}

/** Month end for all towns: roll statistics, reputation and growth. */
export function monthlyTowns(world: World): void {
  let built = false;
  world.map.towns.forEach((town, id) => {
    const s = world.townStats[id]!;
    s.pickedLastMonth = s.pickedThisMonth;
    s.yoursLastMonth = s.yoursThisMonth;
    s.yoursThisMonth = 0;
    s.foodLastMonth = s.foodThisMonth;
    s.planksLastMonth = s.planksThisMonth;
    s.fuelLastMonth = s.fuelThisMonth;
    s.carsLastMonth = s.carsThisMonth;
    s.pickedThisMonth = 0;
    s.foodThisMonth = 0;
    s.planksThisMonth = 0;
    s.fuelThisMonth = 0;
    s.carsThisMonth = 0;

    // Reputation: good service raises it; without service it drifts back to the start value.
    const r = data.reputation;
    const served = s.yoursLastMonth > 0 || s.powerLastMonth > 0;
    if (served) s.reputation = Math.min(100, s.reputation + r.servedPerMonth);
    else if (s.reputation < r.start) s.reputation = Math.min(r.start, s.reputation + r.drift);
    else if (s.reputation > r.start) s.reputation = Math.max(r.start, s.reputation - r.drift);

    // Growth, limited by room in the houses.
    const rate = growthRate(s);
    const houses = countHouses(world, id);
    const room = houses * data.maxPeoplePerHouse;
    s.carry += town.population * rate;
    const add = Math.floor(s.carry);
    s.carry -= add;
    const before = town.population;
    town.population = Math.min(Math.max(town.population, room), town.population + add);
    s.growthLastMonth = before > 0 ? (town.population - before) / before : 0;

    // New houses for the new people.
    let need = Math.ceil(town.population / data.peoplePerHouse) - houses;
    for (let k = 0; k < data.maxHousesPerMonth && need > 0; k++) {
      if (!buildHouse(world, id)) {
        if (!extendStreet(world, id) || !buildHouse(world, id)) break;
      }
      need--;
      built = true;
    }
  });
  if (built) {
    for (const stop of world.stops.values()) Object.assign(stop, stopCatchment(world.map, stop));
    world.labelsDirty = true;
  }
}

/** Houses of a town (town tiles without a street). */
function countHouses(world: World, townId: number): number {
  const { occupant, occupantId } = world.map;
  let n = 0;
  const town = world.map.towns[townId]!;
  const R = data.maxRadius + 2;
  forArea(world, town.x, town.y, R, (i) => {
    if (occupant[i] === Occupant.Town && occupantId[i] === townId && world.roads[i] === 0) n++;
  });
  return n;
}

function forArea(world: World, cx: number, cy: number, r: number, fn: (i: number, x: number, y: number) => void): void {
  const { width, height } = world.map;
  for (let y = Math.max(0, cy - r); y <= Math.min(height - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(width - 1, cx + r); x++) fn(y * width + x, x, y);
  }
}

/** A tile the town may build on: empty land the player has not used. */
function freeLand(world: World, i: number, centreHeight: number): boolean {
  const { map } = world;
  return (
    map.occupant[i] === Occupant.None &&
    map.water[i] === WaterKind.None &&
    map.terrain[i] !== Terrain.Rock &&
    map.terrain[i] !== Terrain.Farmland &&
    world.roads[i] === 0 &&
    world.rails[i] === 0 &&
    deckOf(world, i) === 0 &&
    world.stopAt[i]! < 0 &&
    world.depotAt[i]! < 0 &&
    !hasTransformer(world, i) &&
    Math.abs(map.heights[i]! - centreHeight) <= 2
  );
}

function isTownStreet(world: World, i: number): boolean {
  return world.roads[i] !== 0 && world.roadOwner[i] === RoadOwner.Town;
}

/** Builds one house next to a town street, as close to the centre as possible. */
function buildHouse(world: World, townId: number): boolean {
  const { map } = world;
  const town = map.towns[townId]!;
  const { width, height } = map;
  const h0 = map.heights[town.y * width + town.x]!;
  const lines = streetLines(world, town);
  let best = -1;
  let bestScore = Infinity;
  forArea(world, town.x, town.y, data.maxRadius, (i, x, y) => {
    // Streets may run below power lines, but houses may not.
    if (!freeLand(world, i, h0) || world.power[i] !== 0) return;
    let street = false;
    let blocksEnd = false;
    for (const d of DIRS) {
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const n = ny * width + nx;
      if (!isTownStreet(world, n)) continue;
      street = true;
      // Keep the tile straight ahead of a dead end free, if the street can grow there.
      if (world.roads[n] === d.bit && streetFits(world, lines, x, y, d.dx !== 0)) blocksEnd = true;
    }
    if (!street || blocksEnd || keptForStreet(world, lines, x, y)) return;
    // Closest to the centre first; a seeded tie-break keeps towns from looking too regular.
    const score = Math.abs(x - town.x) + Math.abs(y - town.y) + world.townRng.next() * 0.9;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  if (best < 0) return false;
  if (map.terrain[best] === Terrain.Forest || map.terrain[best] === Terrain.Jungle || map.terrain[best] === Terrain.Desert) {
    map.terrain[best] = Terrain.Grass;
  }
  map.occupant[best] = Occupant.Town;
  map.occupantId[best] = townId;
  world.townChanged(best);
  return true;
}

/** How far along the track from tile `i` the nearest switch, signal, platform and town crossing are, one way. */
function trackAhead(world: World, i: number, step: number): { far: number; what: 'switch' | 'signal' | 'platform' | 'end'; crossing: number } {
  let crossing = Infinity;
  for (let far = 1; far <= data.crossing.shortTrack; far++) {
    const t = i + step * far;
    if (t < 0 || t >= world.size || Math.abs((t % world.map.width) - (i % world.map.width)) > far || world.rails[t] === 0) return { far, what: 'end', crossing };
    if (world.stopAt[t]! >= 0) return { far, what: 'platform', crossing };
    if (world.signals[t] !== 0) return { far, what: 'signal', crossing };
    if (exits(world, t) > 2) return { far, what: 'switch', crossing };
    if (world.roads[t] !== 0 && world.roadOwner[t] === RoadOwner.Town) crossing = Math.min(crossing, far);
    // Behind a bend it is looked at no further.
    if (world.rails[t] !== world.rails[i]) return { far, what: 'end', crossing };
  }
  return { far: Infinity, what: 'end', crossing };
}

/** Whether a new level crossing here leaves the trains alone: their places to wait, switches and platforms. */
function trackMayBeCrossed(world: World, i: number, step: number): boolean {
  const c = data.crossing;
  const ways = [trackAhead(world, i, step), trackAhead(world, i, -step)] as const;
  for (const w of ways) {
    if (w.crossing < c.apart) return false;
    if (w.what === 'signal' && w.far <= c.fromSignal) return false;
    if ((w.what === 'switch' || w.what === 'platform') && w.far <= c.fromSwitch) return false;
  }
  // A short piece between two switches is a place where trains pass each other.
  return !(ways.every((w) => w.what === 'switch') && ways[0].far + ways[1].far <= c.shortTrack);
}

/** The way straight on from street tile `i` across track and roads to the first tile behind them; null if it cannot cross. */
function wayAcross(world: World, i: number, dx: number, dy: number): number[] | null {
  const { width, height } = world.map;
  const path = [i];
  let [x, y] = [i % width, Math.floor(i / width)];
  while (path.length <= data.crossing.maxTiles + 1) {
    x += dx;
    y += dy;
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    const t = y * width + x;
    path.push(t);
    if (world.rails[t] === 0 && world.roads[t] === 0) return path.length > 2 && planCrossing(world, path) ? path : null;
    if (world.stopAt[t]! >= 0 || world.depotAt[t]! >= 0 || world.portal[t] !== 0 || roadAlongside(world, x, y, dx !== 0)) return null;
    // Only straight across, at a right angle.
    if (world.roads[t] !== 0 && (world.rails[t] !== 0 || world.roads[t] !== (dx !== 0 ? 5 : 10))) return null;
    if (world.rails[t] !== 0 && !trackMayBeCrossed(world, t, dx !== 0 ? width : 1)) return null;
  }
  return null;
}

/** The same rules as for the player's roads, on the ground as it is. */
function planCrossing(world: World, path: readonly number[]): boolean {
  const plan = planRoad(world, path);
  return plan.ok && plan.raised.length === 0 && plan.tiles.every((t) => !t.bridge);
}

/** Extends one of the town's streets by a tile outwards, onto free land, or across what is in the way. */
function extendStreet(world: World, townId: number): boolean {
  const { map } = world;
  const town = map.towns[townId]!;
  const { width, height } = map;
  const h0 = map.heights[town.y * width + town.x]!;
  const lines = streetLines(world, town);
  let best = null as number[] | null;
  let bestScore = Infinity;
  forArea(world, town.x, town.y, data.maxRadius - 1, (i, x, y) => {
    if (!isTownStreet(world, i) || world.rails[i] !== 0 || world.stopAt[i]! >= 0 || world.portal[i] !== 0 || deckOf(world, i) !== 0) return;
    // Only streets that belong to this town (nearest town centre).
    if (nearestTown(world, x, y) !== townId) return;
    for (const d of DIRS) {
      if (x + d.dx < 0 || y + d.dy < 0 || x + d.dx >= width || y + d.dy >= height || (world.roads[i]! & d.bit) !== 0) continue;
      let path: number[] | null = [i, (y + d.dy) * width + x + d.dx];
      if (world.rails[path[1]!] !== 0 || world.roads[path[1]!] !== 0) path = wayAcross(world, i, d.dx, d.dy);
      if (!path) continue;
      const n = path[path.length - 1]!;
      const [nx, ny] = [n % width, Math.floor(n / width)];
      if (!freeLand(world, n, h0) || Math.max(Math.abs(nx - town.x), Math.abs(ny - town.y)) > data.maxRadius) continue;
      if (path.length === 2 && Math.abs(map.heights[n]! - map.heights[i]!) > costs.maxRoadClimb) continue;
      const outward = Math.abs(nx - town.x) + Math.abs(ny - town.y) > Math.abs(x - town.x) + Math.abs(y - town.y);
      if (!outward) continue;
      if (!streetFits(world, lines, nx, ny, d.dx !== 0) || roadAlongside(world, x, y, d.dx !== 0)) continue;
      const score = Math.abs(nx - town.x) + Math.abs(ny - town.y) + world.townRng.next() * 0.9;
      if (score < bestScore) {
        bestScore = score;
        best = path;
      }
    }
  });
  if (!best) return false;
  const a = best[0]!;
  const b = best[best.length - 1]!;
  const before = best[best.length - 2]!;
  world.roads[a] = world.roads[a]! | dirBetween(width, a, best[1]!);
  world.roads[b] = world.roads[b]! | dirBetween(width, b, before);
  for (let k = 1; k + 1 < best.length; k++) world.townCrossed(best[k]!, dirBetween(width, best[k]!, best[k - 1]!) | dirBetween(width, best[k]!, best[k + 1]!));
  joinStreets(world, before, b);
  world.roadOwner[b] = RoadOwner.Town;
  map.terrain[b] = Terrain.Grass;
  world.townChanged(a);
  world.townChanged(b);
  return true;
}

/** Where the streets of a town may run: these distances from its centre lines. */
interface StreetLines {
  x: number;
  y: number;
  /** Distance of the first line from the centre; the next follow every `GRID` tiles. */
  first: number;
}

/** Streets lie 3 tiles apart, so there is always room for two rows of houses between them. */
const GRID = 3;

/** Bigger towns start with a ring of streets 2 tiles from the centre; the grid carries on from there. */
function streetLines(world: World, town: { x: number; y: number }): StreetLines {
  const { width, height } = world.map;
  const ring = [-2, 2].some((dx) =>
    [-2, 2].some((dy) => {
      const [x, y] = [town.x + dx, town.y + dy];
      return x >= 0 && y >= 0 && x < width && y < height && isTownStreet(world, y * width + x);
    }),
  );
  return { x: town.x, y: town.y, first: ring ? 2 : GRID };
}

function onLine(first: number, offset: number): boolean {
  const d = Math.abs(offset);
  return d === 0 || (d >= first && (d - first) % GRID === 0);
}

/** Whether a road runs right beside a tile in the same direction, leaving no room for houses between. */
function roadAlongside(world: World, x: number, y: number, alongX: boolean): boolean {
  const { width, height } = world.map;
  for (const d of DIRS) {
    if ((d.dx !== 0) === alongX) continue;
    const [nx, ny] = [x + d.dx, y + d.dy];
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    const bits = world.roads[ny * width + nx]!;
    if (DIRS.some((q) => (q.dx !== 0) === alongX && (bits & q.bit) !== 0)) return true;
  }
  return false;
}

/** Whether a street may run through a tile: on a line of the grid, and never beside another road. */
function streetFits(world: World, lines: StreetLines, x: number, y: number, alongX: boolean): boolean {
  return onLine(lines.first, alongX ? y - lines.y : x - lines.x) && !roadAlongside(world, x, y, alongX);
}

/** Tiles outside the old centre where a street can still come are kept free of houses. */
function keptForStreet(world: World, lines: StreetLines, x: number, y: number): boolean {
  if (Math.max(Math.abs(x - lines.x), Math.abs(y - lines.y)) <= 2) return false;
  return streetFits(world, lines, x, y, true) || streetFits(world, lines, x, y, false);
}

/** Links a new street tile `b`, reached from `a`, to the town streets it runs into. */
function joinStreets(world: World, a: number, b: number): void {
  const { width, height, heights } = world.map;
  const x = b % width;
  const y = (b - x) / width;
  for (const d of DIRS) {
    const [nx, ny] = [x + d.dx, y + d.dy];
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    const n = ny * width + nx;
    if (n === a || !isTownStreet(world, n) || world.rails[n] !== 0 || world.stopAt[n]! >= 0 || world.portal[n] !== 0 || deckOf(world, n) !== 0) continue;
    if (Math.abs(heights[n]! - heights[b]!) > costs.maxRoadClimb) continue;
    if (roadAlongside(world, x, y, d.dx !== 0) || roadAlongside(world, nx, ny, d.dx !== 0)) continue;
    world.roads[b] = world.roads[b]! | d.bit;
    world.roads[n] = world.roads[n]! | dirBetween(width, n, b);
    world.townChanged(n);
  }
}

function nearestTown(world: World, x: number, y: number): number {
  let best = -1;
  let bestD = Infinity;
  for (const t of world.map.towns) {
    const d = Math.abs(t.x - x) + Math.abs(t.y - y);
    if (d < bestD) {
      bestD = d;
      best = t.id;
    }
  }
  return best;
}
