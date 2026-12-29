/**
 * Tunnels (GDD 5.1). Roads and track have a second layer below the ground: tile
 * `i` underground has the number `i + size`, where `size` is the number of tiles
 * on the map. `roads` and `rails` hold both layers, so vehicles drive through a
 * tunnel like anywhere else, and what stands on the hill above is not touched.
 *
 * A tunnel is a straight line between two entrances at the same height. An
 * entrance is an ordinary tile with one side leading underground.
 */
import { deckOf, ontoDeck } from './flyover.ts';
import { hasTransformer } from './power.ts';
import costs from '../data/costs.json' with { type: 'json' };
import { Occupant, WaterKind } from '../mapgen/types.ts';
import { DIRS, dirInfo } from './constants.ts';
import { isBend, twinOf } from './diagonal.ts';
import type { RoadState } from './roads.ts';

/** The most tiles a tunnel can have, with its entrances. */
export const MAX_TUNNEL = costs.maxTunnelTiles;

export type TunnelKind = 'road' | 'rail';

export interface TunnelPlan {
  ok: boolean;
  reason?: string;
  /** From entrance to entrance, as tiles on the map. */
  tiles: number[];
  /** Direction bit from the first entrance to the other. */
  dir: number;
  cost: number;
}

/** The tile on the map that a tile is on or below. */
export const above = (size: number, i: number): number => (i >= size ? i - size : i);

/** Whether the tile's tunnel entrance (if any) is one of this kind. */
const layerOf = (state: RoadState, kind: TunnelKind): Uint8Array => (kind === 'road' ? state.roads : state.rails);
const inUse = (state: RoadState, i: number): boolean => state.roads[state.portal.length + i] !== 0 || state.rails[state.portal.length + i] !== 0;

/**
 * Plans a tunnel from `start` in the direction of `towards`. It comes out where
 * the ground is back at the height of the entrance.
 */
export function planTunnel(state: RoadState, kind: TunnelKind, start: number, towards: number): TunnelPlan {
  const { map } = state;
  const { width, height, heights } = map;
  const [x0, y0] = [start % width, Math.floor(start / width)];
  const [dx, dy] = [(towards % width) - x0, Math.floor(towards / width) - y0];
  const bit = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 2 : 8) : dy > 0 ? 4 : 1;
  const d = dirInfo(bit);
  const plan: TunnelPlan = { ok: false, tiles: [start], dir: bit, cost: 0 };
  const no = (reason: string): TunnelPlan => ({ ...plan, reason });
  if (start === towards) return no('Drag from the foot of a hill towards the other side');
  const h = heights[start]!;
  for (let k = 1; ; k++) {
    const [x, y] = [x0 + d.dx * k, y0 + d.dy * k];
    if (x < 0 || y < 0 || x >= width || y >= height) return no('The tunnel would leave the map');
    const i = y * width + x;
    if (k >= MAX_TUNNEL) return no(`Tunnels can be at most ${MAX_TUNNEL} tiles long`);
    if (heights[i]! < h || (heights[i] === h && k === 1)) {
      return no(k === 1 ? 'Start right at the foot of a hill, where the ground rises' : 'The ground is lower on the other side – start further down');
    }
    plan.tiles.push(i);
    if (heights[i] === h && map.water[i] === WaterKind.None) break;
    if (map.water[i] !== WaterKind.None) return no('Tunnels cannot go under water');
    if (inUse(state, i)) return no(twinOf(state.rails, i) ? 'Two tracks side by side are in the way' : deckOf(state, i) ? 'A bridge is in the way' : 'Another tunnel is in the way');
  }
  const problem = entranceProblem(state, kind, start, d.opposite) ?? entranceProblem(state, kind, plan.tiles[plan.tiles.length - 1]!, bit);
  if (problem) return no(problem);
  return { ...plan, ok: true, cost: plan.tiles.length * costs.tunnelPerTile };
}

/** Why tile `i` cannot be an entrance whose way out goes in direction `out`, or null. */
function entranceProblem(state: RoadState, kind: TunnelKind, i: number, out: number): string | null {
  const { map } = state;
  const own = layerOf(state, kind)[i]!;
  const other = layerOf(state, kind === 'road' ? 'rail' : 'road')[i]!;
  if (map.water[i] !== WaterKind.None) return 'The entrance cannot be in water';
  if (map.occupant[i] === Occupant.Industry) return 'An industry is in the way of the entrance';
  if (map.occupant[i] === Occupant.Headquarters) return 'Your headquarters is in the way of the entrance';
  if (map.occupant[i] === Occupant.Airport) return 'An airport is in the way of the entrance';
  if (own !== 0 && state.level[i] !== map.heights[i]) return 'The entrance cannot be on a raised road or track';
  if (map.occupant[i] === Occupant.Town && own === 0) return 'Houses are in the way of the entrance';
  if (state.portal[i] !== 0) return 'There is already a tunnel entrance here';
  if (inUse(state, i)) return twinOf(state.rails, i) ? 'Two tracks side by side are in the way' : 'Another tunnel is in the way';
  if (ontoDeck(state, i) !== 0) return 'The ramp of a bridge is in the way of the entrance';
  if (state.stopAt[i]! >= 0) return 'A stop is in the way of the entrance';
  if (state.depotAt[i]! >= 0) return 'A depot is in the way of the entrance';
  if (hasTransformer(state, i)) return 'A transformer station is in the way of the entrance';
  if (other !== 0) return kind === 'road' ? 'Track is in the way of the entrance' : 'A road is in the way of the entrance';
  if ((own & ~out) !== 0) return `The ${kind === 'road' ? 'road' : 'track'} must lead straight into the hill`;
  return null;
}

/** Why a road or track may not be laid from tile `i` to these neighbours because of a tunnel entrance. */
export function portalProblem(state: RoadState, kind: TunnelKind, i: number, dirs: readonly number[]): string | null {
  const into = state.portal[i]!;
  if (into === 0) return null;
  if ((layerOf(state, kind)[i]! & into) === 0) return 'A tunnel entrance is in the way';
  return dirs.every((d) => d === dirInfo(into).opposite) ? null : 'Only the way straight out of a tunnel can be joined';
}

/** The tiles of the tunnel behind an entrance, from it to the other entrance. */
export function tunnelAt(state: RoadState, entrance: number): number[] {
  const bit = state.portal[entrance]!;
  if (bit === 0) return [];
  const d = dirInfo(bit);
  const step = d.dx + d.dy * state.map.width;
  const out = [entrance];
  let i = entrance + step;
  while (out.length < MAX_TUNNEL && state.portal[i] !== d.opposite) {
    out.push(i);
    i += step;
  }
  out.push(i);
  return out;
}

/**
 * The tile that the road or track on `i` leads to in direction `d`, or -1. At an
 * entrance that is the first tile underground, and the other way round.
 */
export function linkedTile(bits: Uint8Array, width: number, size: number, i: number, d: (typeof DIRS)[number]): number {
  if ((bits[i]! & d.bit) === 0) return -1;
  const here = above(size, i);
  const x = (here % width) + d.dx;
  const n = here + d.dx + d.dy * width;
  if (x < 0 || x >= width || n < 0 || n >= size) return -1;
  const deep = i >= size ? size : 0;
  // The second of two tracks on a tile is above the ground (see diagonal.ts).
  if (deep && isBend(bits[i]!)) return (bits[n]! & d.opposite) !== 0 ? n : (twinOf(bits, n) & d.opposite) !== 0 ? n + size : -1;
  if (((bits[n + deep] ?? 0) & d.opposite) !== 0) return n + deep;
  const across = n + size - deep;
  return ((bits[across] ?? 0) & d.opposite) !== 0 ? across : -1;
}
