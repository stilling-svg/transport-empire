/** What each build arrow around a tile would build (GDD 8). */
import { WaterKind } from '../mapgen/types.ts';
import { MAX_BRIDGE } from '../sim/bridges.ts';
import type { RoadPlan } from '../sim/roads.ts';
import { looseEnd, pairsOn } from '../sim/strokes.ts';
import type { World } from '../sim/world.ts';

/** Bits of a road or track that run along x (east and west). */
const ALONG_X = 2 | 8;
const ALONG_Y = 1 | 4;

export interface ArrowStep {
  ok: boolean;
  /** Why the arrow cannot be used. */
  reason?: string;
  /** Tiles to build on, starting with the tile the arrows stand around. */
  path: number[];
  cost: number;
  /** Whether it adds anything; false when the road or track is already there. */
  builds: boolean;
  /** Whether it adds a bridge, which is too dear to build by accident. */
  bridge: boolean;
  /** Whether low ground is raised, which costs extra. */
  raises: boolean;
  /** What is wrong with the starting tile itself, if anything. */
  startReason?: string;
}

/**
 * One press of the arrow pointing (dx, dy) from tile `from`: one tile straight
 * on, or two tiles for a diagonal. Water, and roads or track lying across, are
 * passed in one go, because a bridge or crossing cannot end halfway.
 */
export function arrowStep(world: World, kind: 'road' | 'rail', from: number, dx: number, dy: number): ArrowStep {
  const { width, height, water } = world.map;
  const x = from % width;
  const y = (from - x) / width;
  const plan = (path: number[]): RoadPlan => (kind === 'road' ? world.planRoad(path) : world.planRail(path));
  const on = (u: number, v: number): boolean => u >= 0 && v >= 0 && u < width && v < height;
  if (!on(x + dx, y + dy)) return { ok: false, reason: 'The edge of the map is in the way', path: [from], cost: 0, builds: false, bridge: false, raises: false };

  if (dx !== 0 && dy !== 0) {
    // Carry on the zigzag of a diagonal: turn away from the way it came.
    const bits = (kind === 'road' ? world.roads : world.rails)[from]!;
    let xFirst = (bits & ALONG_X) === 0 || (bits & ALONG_Y) !== 0;
    if (kind === 'rail') {
      const end = looseEnd(world, from);
      if (end !== 0) {
        xFirst = (end & ALONG_Y) !== 0;
        // Across another line rather than along it for a while.
        const along = (alongX: boolean): boolean => pairsOn(world.rails, world.strokes, from).includes(end | (alongX ? (dx > 0 ? 2 : 8) : dy > 0 ? 4 : 1));
        if (along(xFirst) && !along(!xFirst)) xFirst = !xFirst;
      }
    }
    const via = (alongX: boolean): number[] => [from, from + (alongX ? dx : dy * width), from + dx + dy * width];
    const first = result(via(xFirst), plan(via(xFirst)));
    if (first.ok) return first;
    const second = result(via(!xFirst), plan(via(!xFirst)));
    return second.ok ? second : first;
  }

  const other = kind === 'road' ? world.rails : world.roads;
  const path = [from];
  for (let k = 1; k <= MAX_BRIDGE + 1 && on(x + dx * k, y + dy * k); k++) {
    const i = from + k * (dx + dy * width);
    path.push(i);
    if (water[i] === WaterKind.None && other[i] === 0) break;
  }
  const step = result(path, plan(path));
  // Water up to the edge of the map: the hint for a drag would make no sense.
  if (!step.ok && path.length <= MAX_BRIDGE + 1 && water[path[path.length - 1]!] !== WaterKind.None) step.reason = 'There is no land on the other side';
  return step;
}

function result(path: number[], plan: RoadPlan): ArrowStep {
  return {
    ok: plan.ok,
    reason: plan.reason,
    path,
    cost: plan.cost,
    builds: plan.ok && plan.links.length + plan.raised.length + (plan.twins?.length ?? 0) + (plan.joins?.length ?? 0) > 0,
    raises: plan.raised.length > 0,
    bridge: plan.tiles.some((t) => t.bridge && t.cost > 0),
    startReason: plan.tiles[0]?.reason,
  };
}
