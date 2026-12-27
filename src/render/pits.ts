/**
 * Open pits beside the coal and iron ore mines. Appearance only: they lie on free, level
 * ground next to the mine, cost nothing and are in nobody's way. When the
 * player builds there, the pit moves to another free place or disappears.
 */
import { deckOf } from '../sim/flyover.ts';
import { Occupant, Terrain, WaterKind } from '../mapgen/types.ts';
import type { World } from '../sim/world.ts';
import { shoreOf } from './coast.ts';
import { tileHash } from './iso.ts';

export interface Pit {
  industry: number;
  /** Back corner of its 2x2 tiles on the map. */
  x: number;
  y: number;
}

/** Places for a pit around a mine: side by side first, then corner to corner, then with a gap. */
const PLACES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[2, 0], [0, 2], [-2, 0], [0, -2]],
  [[2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2]],
  [[2, 2], [-2, 2], [2, -2], [-2, -2]],
  [[3, 0], [0, 3], [-3, 0], [0, -3], [3, 1], [1, 3], [-3, 1], [1, -3], [3, -1], [-1, 3], [-3, -1], [-1, -3]],
];

const cache = new WeakMap<World, Map<number, Pit>>();

/** The pit on each tile that has one. */
export function pitsOf(world: World): ReadonlyMap<number, Pit> {
  let p = cache.get(world);
  if (!p) cache.set(world, (p = findPits(world)));
  return p;
}

/** Looks again after building or when a mine opens or closes. Returns the tiles that look different now. */
export function refreshPits(world: World): number[] {
  const old = cache.get(world);
  const now = findPits(world);
  cache.set(world, now);
  if (!old) return [];
  const same = (a: Pit | undefined, b: Pit | undefined): boolean => a?.x === b?.x && a?.y === b?.y;
  return [...new Set([...old.keys(), ...now.keys()])].filter((i) => !same(old.get(i), now.get(i)));
}

function findPits(world: World): Map<number, Pit> {
  const { map } = world;
  const { width, height } = map;
  const out = new Map<number, Pit>();
  const free = (i: number): boolean =>
    map.occupant[i] === Occupant.None &&
    map.water[i] === WaterKind.None &&
    map.terrain[i] !== Terrain.Farmland &&
    world.roads[i] === 0 &&
    world.rails[i] === 0 &&
    deckOf(world, i) === 0 &&
    world.power[i] === 0 &&
    world.stopAt[i]! < 0 &&
    world.depotAt[i]! < 0 &&
    !out.has(i) &&
    shoreOf(world, i) === '';
  for (const ind of map.industries) {
    if ((ind.type !== 'coal_mine' && ind.type !== 'iron_mine') || world.industryStats[ind.id]?.closed !== false) continue;
    const ground = map.heights[ind.y * width + ind.x]!;
    const turn = tileHash(ind.x, ind.y) >>> 9;
    search: for (const places of PLACES) {
      for (let k = 0; k < places.length; k++) {
        const [dx, dy] = places[(k + turn) % places.length]!;
        const [x, y] = [ind.x + dx, ind.y + dy];
        if (x < 0 || y < 0 || x + 1 >= width || y + 1 >= height) continue;
        const first = y * width + x;
        const tiles = [first, first + 1, first + width, first + width + 1];
        if (!tiles.every((i) => free(i) && map.heights[i] === map.heights[first]) || Math.abs(map.heights[first]! - ground) > 2) continue;
        for (const i of tiles) out.set(i, { industry: ind.id, x, y });
        break search;
      }
    }
  }
  return out;
}
