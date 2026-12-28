/**
 * Oil platforms at sea (GDD 5.4). From 1940 they open now and then on maps with
 * enough open water. Only ships get there, so there is always a refinery that
 * a harbour on the same water can reach. A platform brings its own landing.
 */
import data from '../data/ships.json' with { type: 'json' };
import economy from '../data/economy.json' with { type: 'json' };
import mapRules from '../data/mapgen.json' with { type: 'json' };
import { farFromSupply } from '../mapgen/supply.ts';
import { TUTORIAL_SEED } from '../mapgen/tutorialMap.ts';
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS } from './constants.ts';
import { addIndustry, findIndustrySpot, industryName } from './events.ts';
import type { Stop } from './types.ts';
import { beside, bodyOf, bodySize, isOpenWater } from './water.ts';
import type { World } from './world.ts';

const R = data.rigs;
const REACH = economy.stationCatchmentRadius;

/** The waters (see water.ts) that a harbour in reach of a 2x2 industry at (x, y) could stand in. */
function waters(world: World, x: number, y: number): Set<number> {
  const out = new Set<number>();
  for (let dy = -REACH; dy <= REACH + 1; dy++) {
    for (let dx = -REACH; dx <= REACH + 1; dx++) {
      const i = beside(world, y * world.map.width + x, dx, dy);
      if (i < 0 || !isOpenWater(world, i)) continue;
      const body = bodyOf(world, i);
      if (bodySize(world, body) < R.minWater) continue;
      const dry = DIRS.some((d) => {
        const n = beside(world, i, d.dx, d.dy);
        return n >= 0 && world.map.water[n] === WaterKind.None;
      });
      if (dry) out.add(body);
    }
  }
  return out;
}

/** Whether a platform fits with its top-left corner here: open water all round, away from land and other things. */
function fits(world: World, corner: number): boolean {
  for (let dy = -R.minFromLand; dy <= R.minFromLand + 1; dy++) {
    for (let dx = -R.minFromLand; dx <= R.minFromLand + 1; dx++) {
      const n = beside(world, corner, dx, dy);
      if (n < 0 || !isOpenWater(world, n) || world.power[n] !== 0) return false;
    }
  }
  return true;
}

/** Month end: perhaps a new platform. Where no refinery lies at the water, one opens there first. */
export function maybeOpenRig(world: World): void {
  const { map, eventRng } = world;
  if (world.year < R.fromYear || map.usedSeed === TUTORIAL_SEED) return;
  const open = map.industries.filter((_, id) => !world.industryStats[id]!.closed);
  const rigs = open.filter((ind) => ind.type === 'oil_rig').length;
  if (rigs >= R.max[map.settings.size]) return;
  const spots: number[] = [];
  for (let i = 0; i < world.size; i++) if (isOpenWater(world, i) && bodySize(world, bodyOf(world, i)) >= R.minWater && fits(world, i)) spots.push(i);
  if (spots.length === 0 || !eventRng.chance(rigs === 0 ? R.firstChancePerMonth : R.moreChancePerMonth)) return;
  const reached = new Set(open.filter((ind) => ind.type === 'refinery').flatMap((ind) => [...waters(world, ind.x, ind.y)]));
  const good = spots.filter((i) => reached.has(bodyOf(world, i)) && farFromSupply('oil_rig', i % map.width, Math.floor(i / map.width), open));
  if (good.length > 0) {
    openRig(world, eventRng.pick(good));
    return;
  }
  if (reached.size > 0 && spots.some((i) => reached.has(bodyOf(world, i)))) return; // too close to the refinery that is there
  const wanted = new Set(spots.map((i) => bodyOf(world, i)));
  const suits = (x: number, y: number): boolean => [...waters(world, x, y)].some((b) => wanted.has(b)) && map.towns.some((t) => Math.hypot(t.x - x, t.y - y) <= mapRules.chainMaxDistance);
  const spot = findIndustrySpot(world, 'refinery', suits, true);
  if (spot >= 0) addIndustry(world, 'refinery', spot);
}

/** Opens a platform with its landing. */
export function openRig(world: World, corner: number): number {
  const id = addIndustry(world, 'oil_rig', corner);
  // Ships come to the south side of the front corner, which every view shows from one side or another.
  const tile = corner + 1 + world.map.width;
  const stop: Stop = {
    id: world.takeStopId(),
    tile,
    tiles: [tile],
    kinds: ['dock'],
    name: industryName(world, id),
    waiting: {},
    industries: [id],
    towns: [],
    rig: id,
  };
  world.stops.set(stop.id, stop);
  world.stopAt[tile] = stop.id;
  world.quays.set(tile, 4);
  rigChanged(world, tile);
  return id;
}

/** The platform has closed: its landing goes, and ships look for another way. */
export function closeRig(world: World, id: number): void {
  const stop = [...world.stops.values()].find((s) => s.rig === id);
  if (!stop) return;
  world.stops.delete(stop.id);
  world.stopAt[stop.tile] = -1;
  world.quays.delete(stop.tile);
  rigChanged(world, stop.tile);
  world.forgetStop(stop.id);
}

function rigChanged(world: World, tile: number): void {
  world.waterChanges++;
  world.dirty.add(tile);
}

/** Tiles of a platform are in the water; everything else stands on land. */
export const isRigTile = (world: World, i: number): boolean => world.map.water[i] !== WaterKind.None && world.map.occupant[i] === Occupant.Industry;
