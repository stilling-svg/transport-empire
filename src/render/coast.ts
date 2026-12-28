/**
 * How the shore looks and where towns have a harbour front. Appearance only:
 * nothing here changes prices or where things can be built. When the player
 * builds on a quay, the decoration gives way.
 */
import { deckOf } from '../sim/flyover.ts';
import { Occupant, Terrain, WaterKind, type GameMap } from '../mapgen/types.ts';
import { RoadOwner } from '../sim/constants.ts';
import { groundHeight } from './slopes.ts';
import { quayAt } from '../sim/water.ts';
import type { World } from '../sim/world.ts';
import { tileHash } from './iso.ts';

export type Shore = 'beach' | 'cliff' | 'green' | 'quay' | '';

/** Towns with fewer people have a wooden landing with a jetty instead of a stone quay. */
export const STONE_QUAY_FROM = 500;
/** From this size there are warehouses and a crane. */
const WORKING_HARBOUR_FROM = 900;
/** At most this many tiles lie between the houses and the quay. */
const HARBOUR_REACH = 1;

export interface QuayTile {
  town: number;
  stone: boolean;
  /** What stands there; 'none' under a town house or street. */
  prop: 'promenade' | 'warehouse' | 'crane' | 'none';
}

export interface Harbours {
  quays: Map<number, QuayTile>;
  /** Water tiles with a jetty, and the land tile it starts from. */
  jetties: Map<number, number>;
}

const AROUND = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]] as const;

/** Visits the neighbours of tile i: the four at the edges first, then the corners. */
function around(map: GameMap, i: number, visit: (tile: number, k: number) => void): void {
  const x = i % map.width;
  const y = (i - x) / map.width;
  AROUND.forEach(([dx, dy], k) => {
    const [a, b] = [x + dx, y + dy];
    if (a >= 0 && b >= 0 && a < map.width && b < map.height) visit(b * map.width + a, k);
  });
}

const wet = (map: GameMap, i: number): boolean => map.water[i] !== WaterKind.None;

/** Slow noise in [0, 1) that gives stretches of the same kind of shore. */
function stretch(x: number, y: number, seed: number): number {
  const at = (a: number, b: number): number => {
    let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
  };
  const size = 9;
  const [u, v] = [x / size, y / size];
  const [a, b] = [Math.floor(u), Math.floor(v)];
  const f = (t: number): number => t * t * (3 - 2 * t);
  const [s, t] = [f(u - a), f(v - b)];
  return (at(a, b) * (1 - s) + at(a + 1, b) * s) * (1 - t) + (at(a, b + 1) * (1 - s) + at(a + 1, b + 1) * s) * t;
}

/** The kind of shore on a land tile, or '' if it does not touch water. */
export function shoreOf(world: World, i: number): Shore {
  const { map } = world;
  if (i < 0 || wet(map, i)) return '';
  let drop = -99;
  let open = false;
  around(map, i, (j) => {
    if (!wet(map, j)) return;
    drop = Math.max(drop, groundHeight(world, i) - map.heights[j]!);
    if (map.water[j] !== WaterKind.River) open = true;
  });
  if (drop === -99) return '';
  if (harboursOf(world).quays.has(i)) return 'quay';
  if (map.terrain[i] === Terrain.Rock || drop >= 2) return 'cliff';
  if (!open || map.occupant[i] !== Occupant.None || world.depotAt[i]! >= 0) return 'green';
  const t = map.terrain[i];
  if (t === Terrain.Desert) return 'beach';
  const n = stretch(i % map.width, Math.floor(i / map.width), map.width * 31 + map.heights.length);
  // Lakes lie level with their banks: fewer beaches and no cliffs.
  if (drop <= 0) return n < 0.5 && t !== Terrain.Farmland ? 'beach' : 'green';
  if (n > 0.6) return 'cliff';
  return n < 0.55 && t !== Terrain.Farmland ? 'beach' : 'green';
}

const cache = new WeakMap<World, Harbours>();

export function harboursOf(world: World): Harbours {
  let h = cache.get(world);
  if (!h) cache.set(world, (h = findHarbours(world)));
  return h;
}

/** Looks again after building or town growth. Returns the tiles that look different now. */
export function refreshHarbours(world: World): number[] {
  const old = cache.get(world);
  const now = findHarbours(world);
  cache.set(world, now);
  if (!old) return [];
  const changed: number[] = [];
  const same = (a: QuayTile | undefined, b: QuayTile | undefined): boolean => a?.prop === b?.prop && a?.stone === b?.stone;
  for (const i of new Set([...old.quays.keys(), ...now.quays.keys()])) if (!same(old.quays.get(i), now.quays.get(i))) changed.push(i);
  for (const i of new Set([...old.jetties.keys(), ...now.jetties.keys()])) if (old.jetties.get(i) !== now.jetties.get(i)) changed.push(i);
  return changed;
}

/** How many quay tiles a town of this size has at most. */
export function quayLength(population: number): number {
  return population < STONE_QUAY_FROM ? 4 : Math.min(30, 6 + Math.floor(population / 60));
}

function findHarbours(world: World): Harbours {
  const { map } = world;
  const { width } = map;
  const quays: Harbours['quays'] = new Map();
  const jetties: Harbours['jetties'] = new Map();
  const shore: Array<Set<number>> = map.towns.map(() => new Set<number>());

  /** Low enough for a quay, and with water next to it. */
  const atWater = (i: number): boolean => {
    let found = false;
    let steep = false;
    around(map, i, (j) => {
      if (!wet(map, j)) return;
      found = true;
      if (Math.abs(map.heights[i]! - map.heights[j]!) > 2) steep = true;
    });
    return found && !steep;
  };
  const free = (i: number): boolean =>
    !wet(map, i) &&
    map.occupant[i] === Occupant.None &&
    map.terrain[i] !== Terrain.Rock &&
    map.terrain[i] !== Terrain.Farmland &&
    world.roads[i] === 0 &&
    world.rails[i] === 0 &&
    deckOf(world, i) === 0 &&
    world.stopAt[i]! < 0 &&
    world.depotAt[i]! < 0;

  // Dry land within reach of the houses; the far bank of a river does not count.
  const reach = new Map<number, { town: number; steps: number }>();
  const queue: number[] = [];
  for (let i = 0; i < map.occupant.length; i++) {
    if (map.occupant[i] !== Occupant.Town) continue;
    const id = map.occupantId[i]!;
    const town = map.towns[id];
    if (!town) continue;
    reach.set(i, { town: id, steps: 0 });
    queue.push(i);
    // Houses and streets right at the water stand on the quay too.
    if (town.population >= STONE_QUAY_FROM && atWater(i)) quays.set(i, { town: id, stone: true, prop: 'none' });
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const { town, steps } = reach.get(i)!;
    if (steps > 0 && atWater(i)) {
      if (free(i)) shore[town]!.add(i);
      else if (world.roads[i] !== 0 && world.roadOwner[i] === RoadOwner.Town && world.rails[i] === 0 && map.towns[town]!.population >= STONE_QUAY_FROM) {
        quays.set(i, { town, stone: true, prop: 'none' });
      }
    }
    if (steps === HARBOUR_REACH + 1) continue;
    around(map, i, (j, side) => {
      if (side > 3 || wet(map, j) || reach.has(j)) return;
      reach.set(j, { town, steps: steps + 1 });
      queue.push(j);
    });
  }

  for (const town of map.towns) {
    const tiles = shore[town.id]!;
    const stone = town.population >= STONE_QUAY_FROM;
    const working = town.population >= WORKING_HARBOUR_FROM;
    const far = (i: number): number => Math.hypot((i % width) - town.x, Math.floor(i / width) - town.y);
    // Nearest the town centre first, so the front spreads outwards as the town grows.
    const wanted = new Set([...tiles].sort((a, b) => far(a) - far(b) || a - b).slice(0, quayLength(town.population)));
    // No lonely bits of quay.
    const chosen = [...wanted].filter((i) => {
      const group = new Set([i]);
      const next = [i];
      while (next.length > 0 && group.size < 3) {
        around(map, next.pop()!, (j) => {
          if (group.has(j) || !(wanted.has(j) || quays.get(j)?.town === town.id)) return;
          group.add(j);
          next.push(j);
        });
      }
      return group.size >= (stone ? 3 : 2);
    });
    let crane = false;
    chosen.forEach((i, k) => {
      let edge = false;
      around(map, i, (j, side) => void (side < 4 && wet(map, j) && (edge = true)));
      let prop: QuayTile['prop'] = 'promenade';
      if (working && edge && !crane && k >= 3) {
        prop = 'crane';
        crane = true;
      } else if (working && edge && k >= 2 && tileHash(i % width, Math.floor(i / width)) % 5 === 0) prop = 'warehouse';
      quays.set(i, { town: town.id, stone, prop });
    });
    // One jetty: at the first quay tile with open water straight ahead.
    for (const i of chosen) {
      if (quays.get(i)!.prop !== 'promenade') continue;
      let at = -1;
      around(map, i, (j, side) => {
        if (at < 0 && side < 4 && wet(map, j) && map.water[j] !== WaterKind.River && world.roads[j] === 0 && world.rails[j] === 0 && !world.quays.has(j) && quayAt(world, j) < 0 && wet(map, 2 * j - i)) at = j;
      });
      if (at < 0) continue;
      jetties.set(at, i);
      break;
    }
  }
  return { quays, jetties };
}
