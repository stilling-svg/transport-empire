/**
 * Where planes are drawn: taxiing, rolling, climbing, circling and coming down.
 * Plain logic, no drawing. A plane moves up to half a tile in a tick, so its
 * picture is worked out for every tick and drawn between the last two.
 */
import { PLANES, pointAt, runwayDir } from '../sim/airports.ts';
import { LANDING_ROLL, TAKEOFF_ROLL, TAXI_TICKS, circleTicks, landingTicks, pace, takeoffTicks } from '../sim/planes.ts';
import type { Airport, Vehicle } from '../sim/types.ts';
import type { World } from '../sim/world.ts';

/** Height over the runway when a plane passes the gate in the air beyond it (see planes.ts), in steps. */
const GATE_HEIGHT = 3;
/** Steps up or down per tile of flight. */
const CLIMB = 1.1;
/** Ticks to follow a turn: the way it goes, the way it points, and up or down. */
const EASE = 4;
const TURN = 4;
const LIFT = 5;
/** Tiles per tick when it rolls to its place. */
const TAXI = 0.1;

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

const clamp = (t: number): number => Math.max(0, Math.min(1, t));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const gently = (t: number): number => clamp(t) ** 2 * (3 - 2 * clamp(t));
/** A way of length `far` in `ticks` that starts slowly and ends at `speed` tiles per tick. */
const speedUp = (t: number, far: number, speed: number, ticks: number): number => far * gently(t) + speed * ticks * (t ** 3 - t ** 2);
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
      const from = f.stand < 0 ? last : 1 + f.stand;
      const gone = takeoffTicks(v) - f.ticks;
      if (gone < TAXI_TICKS) {
        // Out to the runway and back to its start.
        const t = clamp(gone / TAXI_TICKS);
        const at = pointAt(p, mix(from, start, gently((t - 0.15) / 0.85)), 1 - gently(t / 0.35));
        return { x: at.x, y: at.y, h: base, dx: -rx, dy: -ry, tilt: 0 };
      }
      // Faster and faster along the runway and off the ground near its end.
      const roll = takeoffTicks(v) - TAXI_TICKS;
      const far = speedUp(clamp((gone - TAXI_TICKS) / roll), TAKEOFF_ROLL, pace(v), roll);
      const at = pointAt(p, start, 0);
      const up = clamp((far - last * 0.6) / (TAKEOFF_ROLL - last * 0.6));
      return { x: at.x + rx * far, y: at.y + ry * far, h: base + up ** 1.5 * GATE_HEIGHT, dx: rx, dy: ry, tilt: up > 0 ? 1 : 0 };
    }
    case 'landing': {
      const ticks = landingTicks(v);
      // Down to the start of the runway, then slower and slower to its place.
      const total = PLANES.approach + Math.max(Math.abs(1 + f.stand - start), 2.5);
      const far = total - speedUp(clamp(f.ticks / ticks), total, pace(v) * (total / LANDING_ROLL), ticks);
      const at = pointAt(p, start, 0);
      const up = clamp((PLANES.approach + 0.8 - far) / (PLANES.approach + 0.8));
      return { x: at.x + rx * (far - PLANES.approach), y: at.y + ry * (far - PLANES.approach), h: base + up * GATE_HEIGHT, dx: rx, dy: ry, tilt: up > 0 ? -1 : 0 };
    }
    case 'hold': {
      // A circle that touches the gate.
      const turn = ((f.ticks % circleTicks(v)) / circleTicks(v)) * 2 * Math.PI;
      const [sx, sy] = [-ry, rx];
      const x = f.toX + sx * PLANES.circle * (1 - Math.cos(turn)) + rx * PLANES.circle * Math.sin(turn);
      const y = f.toY + sy * PLANES.circle * (1 - Math.cos(turn)) + ry * PLANES.circle * Math.sin(turn);
      return { x, y, h: base + GATE_HEIGHT, dx: rx * Math.cos(turn) + sx * Math.sin(turn), dy: ry * Math.cos(turn) + sy * Math.sin(turn), tilt: 0 };
    }
    case 'air': {
      const left = Math.hypot(f.toX - f.x, f.toY - f.y);
      const down = base + GATE_HEIGHT + left * CLIMB;
      return { x: f.x, y: f.y, h: Math.min(f.height, down), dx: left > 0 ? (f.toX - f.x) / left : 0, dy: left > 0 ? (f.toY - f.y) / left : 0, tilt: down < f.height ? -1 : 0 };
    }
  }
  return { x: f.x, y: f.y, h: base, dx: rx, dy: ry, tilt: 0 };
}

/** Moves the picture of a plane on to this tick; null in the hangar. */
export function glide(world: World, v: Vehicle, was: Aloft | undefined): Aloft | null {
  const goal = planeGoal(world, v);
  if (!goal) return null;
  const [mx, my] = was ? [goal.x - was.x, goal.y - was.y] : [0, 0];
  const d = Math.hypot(mx, my);
  if (!was || d > 12) return { ...goal, ...(goal.dx === 0 && goal.dy === 0 ? { dx: 1 } : {}), tick: world.tick };
  const ticks = Math.max(0, world.tick - was.tick);
  if (ticks === 0) return was;
  const { phase } = v.flight!;
  const parked = phase === 'stand' || phase === 'wait';
  // Corners become curves, and it never moves faster than a plane can.
  const step = Math.min(d * (1 - Math.exp(-ticks / EASE)), (parked ? TAXI : pace(v) * 1.6) * ticks);
  const [sx, sy] = d > 0 ? [(mx / d) * step, (my / d) * step] : [0, 0];
  // It points the way it moves; at its stand it turns to the terminal.
  const moving = step > 0.02 * ticks;
  const [nx, ny] = moving ? [sx / step, sy / step] : [goal.dx, goal.dy];
  const k = 1 - Math.exp(-ticks / TURN);
  let [dx, dy] = nx === 0 && ny === 0 ? [was.dx, was.dy] : [was.dx + (nx - was.dx) * k, was.dy + (ny - was.dy) * k];
  const len = Math.hypot(dx, dy);
  // Turning right round: over one side.
  [dx, dy] = len < 0.05 ? [-ny, nx] : [dx / len, dy / len];
  const rise = CLIMB * Math.max(0.05 * ticks, step);
  const up = (goal.h - was.h) * (1 - Math.exp(-ticks / LIFT));
  const h = was.h + (phase === 'air' ? Math.max(-rise, Math.min(rise, up)) : up);
  const tilt = phase === 'air' && goal.h - h > 1 ? 1 : goal.tilt;
  return { x: was.x + sx, y: was.y + sy, h, dx, dy, tilt, tick: world.tick };
}

/** The picture part of the way (0 to 1) from one tick to the next. */
export function between(a: Aloft | undefined, b: Aloft, part: number): Aloft {
  if (!a || a.tick >= b.tick || Math.hypot(b.x - a.x, b.y - a.y) > 3 * (b.tick - a.tick)) return b;
  return { ...b, x: mix(a.x, b.x, part), y: mix(a.y, b.y, part), h: mix(a.h, b.h, part), dx: mix(a.dx, b.dx, part), dy: mix(a.dy, b.dy, part) };
}
