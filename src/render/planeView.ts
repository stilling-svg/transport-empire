/** Where planes are drawn: taxiing, rolling, climbing, circling and coming down. Plain logic, no drawing. */
import { PLANES, pointAt, runwayDir } from '../sim/airports.ts';
import { LANDING_TICKS, TAKEOFF_TICKS } from '../sim/planes.ts';
import type { Airport, Vehicle } from '../sim/types.ts';
import type { World } from '../sim/world.ts';

/** Height over the runway when a plane passes the gate in the air beyond it (see planes.ts), in steps. */
const GATE_HEIGHT = 3;
/** Steps up or down per tile of flight, and how fast it turns (ticks). */
const CLIMB = 1.1;
const TURN = 5;
/** Tiles per tick when it rolls to its place. */
const TAXI = 0.1;
/** The most a plane moves on screen in a tick, so that it glides out of its circle onto the approach. */
const FASTEST = 1;
/** Radius and pace of the circles while it waits for the runway. */
const CIRCLE = 3;
const CIRCLING = 0.075;

export interface Aloft {
  x: number;
  y: number;
  /** Height above the sea in steps. */
  h: number;
  dx: number;
  dy: number;
  /** Nose up (1), down (-1) or level. */
  tilt: number;
  tick: number;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * Math.max(0, Math.min(1, t));
export const levelOf = (world: World, p: Airport): number => world.level[world.depots.get(p.id)?.tile ?? 0]!;

/** Where a plane should be now, or null while it is in the hangar. */
export function planeGoal(world: World, v: Vehicle): Omit<Aloft, 'tick'> | null {
  const f = v.flight!;
  const p = world.airports.get(f.airport);
  if (!p) return { x: f.x, y: f.y, h: f.height, dx: 0, dy: 0, tilt: 0 };
  const base = levelOf(world, p);
  const last = PLANES.length - 1;
  const [rx, ry] = runwayDir(p, f.way);
  const start = f.way > 0 ? 0 : last;
  switch (f.phase) {
    case 'hangar':
      return null;
    case 'stand':
    case 'wait': {
      if (f.stand < 0) return null; // still in the hangar
      const at = pointAt(p, 1 + f.stand, 1);
      const nose = pointAt(p, 1 + f.stand, 2);
      return { x: at.x, y: at.y, h: base, dx: nose.x - at.x, dy: nose.y - at.y, tilt: 0 };
    }
    case 'takeoff': {
      const t = 1 - f.ticks / TAKEOFF_TICKS;
      const from = f.stand < 0 ? last : 1 + f.stand;
      if (t < 0.12) {
        const at = pointAt(p, from, mix(1, 0, t / 0.12));
        return { x: at.x, y: at.y, h: base, dx: -rx, dy: -ry, tilt: 0 };
      }
      if (t < 0.45) {
        const at = pointAt(p, mix(from, start, (t - 0.12) / 0.3), 0);
        return { x: at.x, y: at.y, h: base, dx: t < 0.4 ? -rx : rx, dy: t < 0.4 ? -ry : ry, tilt: 0 };
      }
      // Faster and faster along the runway and off the ground near its end.
      const far = ((t - 0.45) / 0.55) ** 1.7 * (last + PLANES.approach);
      const at = pointAt(p, start, 0);
      const up = Math.max(0, far - last * 0.75) / (PLANES.approach + last * 0.25);
      return { x: at.x + rx * far, y: at.y + ry * far, h: base + up * GATE_HEIGHT, dx: rx, dy: ry, tilt: up > 0 ? 1 : 0 };
    }
    case 'landing': {
      const t = 1 - f.ticks / LANDING_TICKS;
      // Down to the start of the runway, then slower and slower to its place.
      const stop = Math.abs(1 + f.stand - start);
      const total = PLANES.approach + Math.max(stop, last * 0.6);
      const far = (1 - (1 - t) ** 1.8) * total;
      const at = pointAt(p, start, 0);
      const up = Math.max(0, PLANES.approach + 0.6 - far) / (PLANES.approach + 0.6);
      return { x: at.x + rx * (far - PLANES.approach), y: at.y + ry * (far - PLANES.approach), h: base + up * GATE_HEIGHT, dx: rx, dy: ry, tilt: up > 0 ? -1 : 0 };
    }
    case 'hold': {
      // A circle that touches the gate.
      const turn = f.ticks * CIRCLING;
      const [sx, sy] = [-ry, rx];
      const x = f.toX + sx * CIRCLE * (1 - Math.cos(turn)) + rx * CIRCLE * Math.sin(turn);
      const y = f.toY + sy * CIRCLE * (1 - Math.cos(turn)) + ry * CIRCLE * Math.sin(turn);
      return { x, y, h: base + GATE_HEIGHT + 2, dx: rx * Math.cos(turn) + sx * Math.sin(turn), dy: ry * Math.cos(turn) + sy * Math.sin(turn), tilt: 0 };
    }
    case 'air': {
      const left = Math.hypot(f.toX - f.x, f.toY - f.y);
      const down = base + GATE_HEIGHT + left * CLIMB;
      return { x: f.x, y: f.y, h: Math.min(f.height, down), dx: left > 0 ? (f.toX - f.x) / left : 0, dy: left > 0 ? (f.toY - f.y) / left : 0, tilt: down < f.height ? -1 : 0 };
    }
  }
  return { x: f.x, y: f.y, h: base, dx: rx, dy: ry, tilt: 0 };
}

/** Moves the picture of a plane towards where it should be; null in the hangar. */
export function glide(world: World, v: Vehicle, was: Aloft | undefined): Aloft | null {
  const goal = planeGoal(world, v);
  if (!goal) return null;
  const { phase } = v.flight!;
  if (!was) return { ...goal, ...(goal.dx === 0 && goal.dy === 0 ? { dx: 1 } : {}), tick: world.tick };
  const ticks = Math.max(0, world.tick - was.tick);
  if (ticks === 0) return was;
  // Heading: over one side when it turns right round.
  const k = 1 - Math.exp(-ticks / TURN);
  let dx = was.dx + (goal.dx - was.dx) * k;
  let dy = was.dy + (goal.dy - was.dy) * k;
  if (goal.dx === 0 && goal.dy === 0) [dx, dy] = [was.dx, was.dy];
  const len = Math.hypot(dx, dy);
  [dx, dy] = len < 0.05 ? [-goal.dy, goal.dx] : [dx / len, dy / len];
  let { x, y, h, tilt } = goal;
  const [mx, my] = [goal.x - was.x, goal.y - was.y];
  const d = Math.hypot(mx, my);
  const most = (phase === 'stand' || phase === 'wait' ? TAXI : FASTEST) * ticks;
  if (d < 12 && d > most) {
    // Rolls to its place after landing or glides onto the approach, nose first.
    x = was.x + (mx / d) * most;
    y = was.y + (my / d) * most;
    [dx, dy] = [was.dx + (mx / d - was.dx) * k, was.dy + (my / d - was.dy) * k];
    const l = Math.hypot(dx, dy) || 1;
    [dx, dy] = [dx / l, dy / l];
  }
  if (phase === 'air' || phase === 'hold' || phase === 'landing') {
    const rise = CLIMB * Math.max(phase === 'landing' ? 0.3 * ticks : 0.05 * ticks, Math.min(d, ticks));
    h = was.h + Math.max(-rise, Math.min(rise, goal.h - was.h));
    if (phase !== 'landing' && h < goal.h - 0.5) tilt = 1;
  }
  return { x, y, h, dx, dy, tilt, tick: world.tick };
}
