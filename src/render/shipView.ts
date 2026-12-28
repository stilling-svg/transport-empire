/** Where ships are drawn: they glide in curves, keep to the right and lie alongside the quay. Plain logic, no drawing. */
import { dirInfo } from '../sim/constants.ts';
import type { Vehicle } from '../sim/types.ts';
import { berthOf, quayAt } from '../sim/water.ts';
import type { World } from '../sim/world.ts';

/** How far ships keep to the right of their course, and how close they come to the quay, in tiles. */
const STARBOARD = 0.12;
const ALONGSIDE = 0.3;
/** How many ticks a ship takes to follow a change of course. */
const EASE = 6;

export interface Afloat {
  x: number;
  y: number;
  /** The way the bow points (unit vector). */
  dx: number;
  dy: number;
  tick: number;
}

/** Where a ship should be now, and which way it should point. */
export function shipGoal(world: World, v: Vehicle): { x: number; y: number; dx: number; dy: number } {
  const { width } = world.map;
  const [x, y] = [(v.tile % width) + 0.5, Math.floor(v.tile / width) + 0.5];
  const quay = quayAt(world, v.tile);
  const next = v.path[v.pathIndex + 1];
  const before = v.path[v.pathIndex - 1];
  const [a, b] = v.state === 'driving' && next !== undefined ? [v.tile, next] : before !== undefined ? [before, v.tile] : [v.tile, v.tile];
  let [dx, dy] = [(b % width) - (a % width), Math.floor(b / width) - Math.floor(a / width)];
  const len = Math.hypot(dx, dy) || 1;
  [dx, dy] = [dx / len, dy / len];
  const mooring = quay >= 0 && berthOf(world, quay) === v.tile && (v.loadingAt >= 0 || (v.state === 'driving' && v.pathIndex === 0 && v.arrivals > 0 && v.progress < 0.5));
  if (mooring) {
    const d = dirInfo(world.quays.get(quay)!);
    // Along the quay, whichever way takes the least turning.
    const [px, py] = [-d.dy, d.dx];
    const s = dx * px + dy * py >= 0 ? 1 : -1;
    const in_ = v.loadingAt >= 0 ? 1 : 1 - v.progress * 2;
    return { x: x - d.dx * ALONGSIDE * in_, y: y - d.dy * ALONGSIDE * in_, dx: px * s, dy: py * s };
  }
  const p = v.state === 'driving' ? v.progress : 0;
  return { x: x + dx * len * p - dy * STARBOARD, y: y + dy * len * p + dx * STARBOARD, dx, dy };
}

/** Moves the picture of a ship towards where it should be. */
export function follow(world: World, v: Vehicle, was: Afloat | undefined): Afloat {
  const goal = shipGoal(world, v);
  const still = goal.dx === 0 && goal.dy === 0;
  if (!was || Math.hypot(goal.x - was.x, goal.y - was.y) > 3) return { ...goal, dx: still ? 1 : goal.dx, tick: world.tick };
  const t = Math.max(0, world.tick - was.tick);
  if (t === 0) return was;
  const k = 1 - Math.exp(-t / EASE);
  let [dx, dy] = still ? [was.dx, was.dy] : [was.dx + (goal.dx - was.dx) * k, was.dy + (goal.dy - was.dy) * k];
  const len = Math.hypot(dx, dy);
  // Turning right round: over one side.
  if (len < 0.05) [dx, dy] = [-goal.dy, goal.dx];
  else [dx, dy] = [dx / len, dy / len];
  return { x: was.x + (goal.x - was.x) * k, y: was.y + (goal.y - was.y) * k, dx, dy, tick: world.tick };
}
