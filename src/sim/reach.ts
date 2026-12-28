/**
 * What a stop reaches (GDD 5.1), tile by tile, for showing it on the map.
 * The same squares decide in computeCatchment what a stop serves.
 */
import economy from '../data/economy.json' with { type: 'json' };
import { Occupant, type GameMap } from '../mapgen/types.ts';
import type { StopKind } from './cargo.ts';
import { isClosed } from './economy.ts';
import { isWide } from './stations.ts';
import type { World } from './world.ts';

/** All tiles in reach of these stop tiles. */
export function reachArea(map: GameMap, tiles: readonly number[], kinds: readonly StopKind[]): Set<number> {
  const { width, height } = map;
  const area = new Set<number>();
  tiles.forEach((tile, k) => {
    const r = isWide(kinds[k]!) ? economy.stationCatchmentRadius : economy.catchmentRadius;
    const x0 = tile % width;
    const y0 = (tile - x0) / width;
    for (let y = Math.max(0, y0 - r); y <= Math.min(height - 1, y0 + r); y++) {
      for (let x = Math.max(0, x0 - r); x <= Math.min(width - 1, x0 + r); x++) area.add(y * width + x);
    }
  });
  return area;
}

export interface Reached {
  /** Ids of the towns and open industries a stop of these kinds can serve. */
  towns: number[];
  industries: number[];
  /** The houses in reach, and every tile of the industries. */
  tiles: number[];
}

/** The towns and industries in an area that stops of these kinds can use: bus stops only serve towns. */
export function reached(world: World, area: ReadonlySet<number>, kinds: readonly StopKind[]): Reached {
  const { occupant, occupantId } = world.map;
  const towns = new Set<number>();
  const industries = new Set<number>();
  const tiles: number[] = [];
  const freight = kinds.some((k) => k !== 'bus');
  for (const i of area) {
    const id = occupantId[i]!;
    if (occupant[i] === Occupant.Town) {
      towns.add(id);
      tiles.push(i);
    } else if (freight && occupant[i] === Occupant.Industry && !isClosed(world, id)) industries.add(id);
  }
  if (industries.size > 0) {
    for (let i = 0; i < world.size; i++) if (occupant[i] === Occupant.Industry && industries.has(occupantId[i]!)) tiles.push(i);
  }
  const sorted = (s: Set<number>): number[] => [...s].sort((a, b) => a - b);
  return { towns: sorted(towns), industries: sorted(industries), tiles };
}
