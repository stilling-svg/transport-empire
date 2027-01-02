/**
 * Warehouses (GDD 5.1): where trucks load and unload. They stand beside a road
 * with one way in, like a depot, so the traffic on the road is not held up.
 * Each takes two trucks at a time; side by side they become one big hall.
 */
import costs from '../data/costs.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS } from './constants.ts';
import { deckOf, ontoDeck } from './flyover.ts';
import { hasTransformer } from './power.ts';
import type { Stop } from './types.ts';
import type { World } from './world.ts';

/** Whether a tile is a warehouse; the loading bays of older games stand on the road itself. */
export function isWarehouse(state: { stopAt: Int32Array; stops?: ReadonlyMap<number, Stop> }, i: number): boolean {
  const id = state.stopAt[i];
  return id !== undefined && id >= 0 && (state.stops?.get(id)?.sheds?.includes(i) ?? false);
}

/** The bit of the side its gates are on, or 0. */
export const gateSide = (world: World, i: number): number => (isWarehouse(world, i) ? world.roads[i]! : 0);

export interface WarehousePlan {
  /** Where it goes: the tile asked for, or free land beside it if that is a road. */
  tile: number;
  /** The road tile in front of the gates, and the way there. */
  road: number;
  dir: (typeof DIRS)[number];
  /** Steps the ground is raised to be level with the road. */
  up: number;
  cost: number;
}
type Refusal = { reason: string };

/** The best way into a warehouse on one tile, or why it cannot stand there. Lower scores are better. */
function planOn(world: World, i: number): (WarehousePlan & { score: number }) | Refusal {
  const { map } = world;
  const { width, height } = map;
  if (map.water[i] !== WaterKind.None) return { reason: 'Cannot build on water' };
  if (world.stopAt[i]! >= 0) return { reason: 'There is already a stop here' };
  if (map.occupant[i] === Occupant.Town) return { reason: 'Houses are in the way' };
  if (map.occupant[i] !== Occupant.None || world.roads[i] !== 0 || world.rails[i] !== 0 || world.depotAt[i]! >= 0 || hasTransformer(world, i) || deckOf(world, i) !== 0) return { reason: 'Something is in the way' };
  const x = i % width;
  const y = (i - x) / width;
  let best: (WarehousePlan & { score: number }) | null = null;
  let why = 'Warehouses must be next to a road';
  for (const dir of DIRS) {
    const [nx, ny] = [x + dir.dx, y + dir.dy];
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    const road = ny * width + nx;
    if (world.roads[road] === 0 || world.depotAt[road]! >= 0 || isWarehouse(world, road)) continue;
    if (map.water[road] !== WaterKind.None || world.rails[road] !== 0 || world.portal[road] !== 0 || deckOf(world, road) !== 0 || ontoDeck(world, road) !== 0) {
      why = 'Not next to a bridge, tunnel or crossing';
      continue;
    }
    if (!world.mayStopOn(road)) {
      why = `This road belongs to ${world.rivalAt(road) ?? 'another company'}`;
      continue;
    }
    const up = world.level[road]! - map.heights[i]!;
    if (up > costs.maxRaise || -up > costs.maxRoadClimb) {
      why = 'The road is too high up or too far down';
      continue;
    }
    // In line with the hall next door, level with the road, and not in front of a stop if there is another way.
    const along = DIRS.some((d) => d.dx * dir.dx + d.dy * dir.dy === 0 && gateSide(world, i + d.dx + d.dy * width) === dir.bit);
    const score = Math.abs(up) * 2 + (world.stopAt[road]! >= 0 ? 1 : 0) - (along ? 3 : 0);
    if (!best || score < best.score) best = { tile: i, road, dir, up: Math.max(0, up), cost: costs.truckStop + Math.max(0, up) * costs.raisePerStep, score };
  }
  return best ?? { reason: why };
}

/** Where a warehouse goes when the player points at a tile: there, or beside the road if it is one. */
export function planWarehouse(world: World, i: number): WarehousePlan | Refusal {
  const { width, height } = world.map;
  if (i < 0 || i >= width * height) return { reason: 'Outside the map' };
  const here = planOn(world, i);
  if (!('reason' in here) || world.roads[i] === 0 || world.depotAt[i]! >= 0 || isWarehouse(world, i)) return here;
  const x = i % width;
  const y = (i - x) / width;
  const beside = DIRS.filter((d) => x + d.dx >= 0 && y + d.dy >= 0 && x + d.dx < width && y + d.dy < height)
    .map((d) => planOn(world, i + d.dx + d.dy * width))
    .filter((p): p is WarehousePlan & { score: number } => !('reason' in p) && p.road === i)
    .sort((a, b) => a.score - b.score);
  return beside[0] ?? { reason: world.mayStopOn(i) ? 'No room beside the road here' : `This road belongs to ${world.rivalAt(i) ?? 'another company'}` };
}
