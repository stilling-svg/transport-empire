/** Where roads and track climb: which sides of a tile lead up, and how that is drawn. */
import { rampShape } from '../art/ramps.ts';
import { WaterKind } from '../mapgen/types.ts';
import { allSides, isBend } from '../sim/diagonal.ts';
import { DIRS } from '../sim/constants.ts';
import type { World } from '../sim/world.ts';

/** Height of the ground as drawn: raised below roads and track. Water keeps its own height under a bridge. */
export function groundHeight(world: World, i: number): number {
  return world.map.water[i] === WaterKind.None ? world.level[i]! : world.map.heights[i]!;
}

/** The sides of tile `i` where its road or track goes up to the next tile; `decks` are the heights of bridges (see sim/flyover.ts). */
export function sidesUp(layer: Uint8Array, heights: Uint8Array, width: number, i: number, decks?: Uint8Array): number {
  let out = 0;
  const sides = allSides(layer, i);
  for (const d of DIRS) {
    if ((sides & d.bit) === 0) continue;
    const n = i + d.dx + d.dy * width;
    // The track may lead onto a bridge above the next tile.
    const deck = decks && (layer[n]! & d.opposite) === 0 && !isBend(layer[n + heights.length]!) && (layer[n + heights.length]! & d.opposite) !== 0;
    if ((deck ? decks[n]! : heights[n]!) > heights[i]!) out |= d.bit;
  }
  return out;
}

/** Whether a tile can be tilted: not with a stop, depot, tunnel mouth, bridge or crossing on it. */
export function canTilt(world: World, i: number): boolean {
  return (
    world.map.water[i] === WaterKind.None &&
    world.stopAt[i]! < 0 &&
    world.depotAt[i]! < 0 &&
    world.portal[i] === 0 &&
    (world.roads[i] === 0) !== (world.rails[i] === 0)
  );
}

/** The shape of the ramp on a tile (see art/ramps.ts), or null; `toView` turns direction bits into view directions. */
export function rampAt(world: World, i: number, toView: (mask: number) => number): string | null {
  if (!canTilt(world, i)) return null;
  const layer = world.roads[i] !== 0 ? world.roads : world.rails;
  const up = sidesUp(layer, world.level, world.map.width, i, world.tunnelHeight);
  return up === 0 ? null : rampShape(toView(allSides(layer, i)), toView(up));
}
