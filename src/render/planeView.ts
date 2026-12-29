/**
 * Where planes are drawn: taxiing, rolling, climbing, circling and coming down.
 * Plain logic, no drawing. A plane moves up to half a tile in a tick, so its
 * picture is worked out for every tick and drawn between the last two.
 */
import { SPINS } from '../art/kinds.ts';
import { PLANES, pointAt, runwayDir } from '../sim/airports.ts';
import { circleTicks, pace, rideOf } from '../sim/planes.ts';
import { along } from '../sim/taxi.ts';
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
export const levelOf = (world: World, p: Airport): number => world.level[world.depots.get(p.id)?.tile ?? 0]!;

/** Where a plane should be now, or null while it is in the hangar. */
export function planeGoal(world: World, v: Vehicle): Omit<Aloft, 'tick'> | null {
  const f = v.flight!;
  const p = world.airports.get(f.airport);
  if (!p) return { x: f.x, y: f.y, h: f.height, dx: 0, dy: 0, tilt: 0 };
  const base = levelOf(world, p);
  const [rx, ry] = runwayDir(p, f.way);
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
    case 'takeoff':
    case 'landing':
    case 'cross': {
      const r = rideOf(v);
      const { a, b, da, db, s } = along(r, r.ticks - f.ticks);
      const at = pointAt(p, a, b);
      const to = pointAt(p, a + da, b + db);
      const [up, down] = [f.phase === 'takeoff' ? clamp((s - r.ground) / (r.length - r.ground)) : 0, f.phase === 'landing' ? clamp(1 - s / r.ground) : 0];
      return { x: at.x, y: at.y, h: base + (up ** 1.4 + down ** 1.2) * GATE_HEIGHT, dx: to.x - at.x, dy: to.y - at.y, tilt: up > 0 ? 1 : down > 0.12 ? -1 : 0 };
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

/** How freely the picture follows (0 to 1): exact on the ground, and gliding over from the one to the other. */
function looseness(v: Vehicle): number {
  const f = v.flight!;
  if (f.phase === 'air' || f.phase === 'hold') return 1;
  if (f.phase !== 'takeoff' && f.phase !== 'landing') return 0;
  const r = rideOf(v);
  const gone = r.ticks - f.ticks;
  if (f.phase === 'takeoff') return clamp((gone - r.mark) / (r.ticks - r.mark));
  // Until it has braked.
  const brake = r.legs[1]!;
  return 1 - clamp(gone / (brake.at + brake.time * 0.6));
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
  const f = v.flight!;
  const { phase } = f;
  // In the air it cuts corners a little. On the ground it is exactly where it should be.
  const loose = looseness(v);
  const step = Math.min(d * (1 - Math.exp(-ticks / (EASE * loose + 0.01))), pace(v) * 1.6 * ticks);
  const [sx, sy] = d > 0 ? [(mx / d) * step, (my / d) * step] : [0, 0];
  const [nx, ny] = (phase === 'air' || phase === 'hold') && step > 0.02 * ticks ? [sx / step, sy / step] : [goal.dx, goal.dy];
  const k = 1 - Math.exp(-ticks / (0.6 + TURN * loose));
  let [dx, dy] = nx === 0 && ny === 0 ? [was.dx, was.dy] : [was.dx + (nx - was.dx) * k, was.dy + (ny - was.dy) * k];
  const len = Math.hypot(dx, dy);
  // Turning right round: over one side.
  [dx, dy] = len < 0.05 ? [-ny, nx] : [dx / len, dy / len];
  const rise = CLIMB * Math.max(0.05 * ticks, step);
  const up = (goal.h - was.h) * (1 - Math.exp(-ticks / (0.6 + LIFT * loose)));
  const h = was.h + (phase === 'air' ? Math.max(-rise, Math.min(rise, up)) : up);
  const tilt = phase === 'air' && goal.h - h > 1 ? 1 : goal.tilt;
  return { x: was.x + sx, y: was.y + sy, h, dx, dy, tilt, tick: world.tick };
}

/** The picture part of the way (0 to 1) from one tick to the next. */
export function between(a: Aloft | undefined, b: Aloft, part: number): Aloft {
  if (!a || a.tick >= b.tick || Math.hypot(b.x - a.x, b.y - a.y) > 3 * (b.tick - a.tick)) return b;
  return { ...b, x: mix(a.x, b.x, part), y: mix(a.y, b.y, part), h: mix(a.h, b.h, part), dx: mix(a.dx, b.dx, part), dy: mix(a.dy, b.dy, part) };
}

/** Turns of the propellers per tick, as steps between their pictures: standing, rolling and at full power. */
const STEPS = [0, 0.3, 0.7] as const;

/** Which picture of its propellers a plane shows, or -1 while they stand still. */
export function spinOf(v: Vehicle, time: number): number {
  const f = v.flight!;
  if (v.model === 'kittiwake' || f.phase === 'hangar' || f.phase === 'stand' || f.phase === 'wait') return -1;
  const power = f.phase === 'air' || f.phase === 'hold' ? 2 : f.phase === 'cross' ? 1 : f.phase === 'takeoff' ? (rideOf(v).ticks - f.ticks >= rideOf(v).mark ? 2 : 1) : f.ticks > rideOf(v).ticks - rideOf(v).mark ? 2 : 1;
  return Math.floor((time + v.id * 7) * STEPS[power]) % SPINS;
}
