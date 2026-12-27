/** What can be seen of a vehicle at a tunnel entrance. */
import { deckOf } from '../sim/flyover.ts';
import type { World } from '../sim/world.ts';
import { TILE_W } from './iso.ts';
import type { Clip } from './mapRenderer.ts';
import type { MapView } from './view.ts';
import type { Place } from './vehiclePath.ts';

/** How far the mouth of a tunnel is from the middle of the entrance tile. */
const MOUTH = 0.32;
/** Half the length of the longest vehicle, in tiles. */
const HALF = 0.3;

/**
 * The part of the screen in which a car at `p` shows: all of it (null), a side
 * of the tunnel mouth, or 'hidden'. `v` and `u` are its place in the view.
 */
export function visiblePart(world: World, view: MapView, p: Place, u: number, v: number): Clip | 'hidden' | null {
  const { width } = world.map;
  const at = world.surface(p.tile);
  const under = at !== p.tile;
  if (under && deckOf(world, at) !== 0) return null;
  // The entrance is this tile, or the one before or after it underground.
  let entrance = -1;
  if (!under) {
    if (world.portal[at] === 0) return null;
    entrance = at;
  } else {
    const step = p.dx !== 0 ? 1 : width;
    const [forward, back] = step === 1 ? [2, 8] : [4, 1];
    for (const [n, bit] of [[at - step, forward], [at + step, back]] as const) {
      if (world.portal[n] === bit && Math.abs(coord(p, step, width) - middle(n, step, width)) < MOUTH + HALF) entrance = n;
    }
    if (entrance < 0) return 'hidden';
  }
  const into = view.maskToView(world.portal[entrance]!);
  const e = view.pointToView((entrance % width) + 0.5, Math.floor(entrance / width) + 0.5);
  // The mouth is a line on the ground; where the vehicle's own line meets it, the screen is divided.
  const [mu, mv] = into & 10 ? [e.u + (into === 2 ? MOUTH : -MOUTH), v] : [u, e.v + (into === 4 ? MOUTH : -MOUTH)];
  const x = (mu - mv) * (TILE_W / 2);
  const all = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
  // Going in along +u or -v moves right on the screen.
  return into === 2 || into === 1 ? { ...all, x1: x } : { ...all, x0: x };
}

const coord = (p: Place, step: number, width: number): number => (step === width ? p.y : p.x);
const middle = (i: number, step: number, width: number): number => (step === width ? Math.floor(i / width) : i % width) + 0.5;
