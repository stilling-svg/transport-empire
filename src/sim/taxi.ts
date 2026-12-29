/**
 * The ways planes roll on an airport: out to the runway, up, down and in to
 * the terminal, and how long each takes. A plane follows its nose all the way
 * and turns on the spot before it leaves its stand, so it never rolls backwards.
 *
 * Places are counted in tiles as in airports.ts: `a` along the runway, `b` from
 * the runway (0) to the terminal (2).
 */
import { PLANES } from './airports.ts';

type Point = readonly [number, number];

interface Leg {
  /** When it starts, how long it takes (ticks), and where on the way it starts. */
  at: number;
  time: number;
  from: number;
  v0: number;
  v1: number;
}

export interface Ride {
  /** Whole ticks from beginning to end. */
  ticks: number;
  points: Point[];
  /** Length of the way up to each point. */
  far: number[];
  legs: Leg[];
  /** Ticks spent turning on the spot first; it stood facing the terminal. */
  pivot: number;
  /** Ticks before the end when it has left the runway for its place (0: not before the end). */
  clear: number;
  /** When the wheels touch the runway (landing), or it starts to speed up (take-off). */
  mark: number;
  /** Where on the way it leaves the ground or comes down to it, and the way's length. */
  ground: number;
  length: number;
}

const LAST = PLANES.length - 1;
/** Beside the middle of the runway, away from the planes at the terminal, when rolling back along it. */
const SIDE = 0.2;
const CORNER = 0.35;
/** Just inside the door of the hangar. */
const DOOR = 1.4;
/** The hangar in place of a stand. */
export const HANGAR = -1;
const placeOf = (stand: number): Point => (stand === HANGAR ? [LAST, DOOR] : [1 + stand, 1]);

/** Builds a way through corners, which it rounds off. */
class Way {
  readonly points: Point[] = [];
  readonly far: number[] = [];
  private corners: Array<{ p: Point; r: number }> = [];

  constructor(start: Point) {
    this.points.push(start);
    this.far.push(0);
  }

  to(a: number, b: number, r = 0): this {
    this.corners.push({ p: [a, b], r });
    return this;
  }

  /** A turn right round from one side of the runway's middle to the other, bulging `out`. */
  round(a: number, side: number, out: number): this {
    this.to(a, side);
    for (let k = 1; k <= 12; k++) {
      const t = (k / 12) * Math.PI;
      this.to(a + out * SIDE * Math.sin(t), side * Math.cos(t));
    }
    return this;
  }

  /** Draws what has been given so far, and returns the length up to here. */
  here(): number {
    this.corners.forEach(({ p, r }, k) => {
      const next = this.corners[k + 1]?.p;
      const before = this.points[this.points.length - 1]!;
      if (r === 0 || !next) return this.add(p);
      const cut = (q: Point): Point => {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const t = Math.min(0.5, r / d);
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      };
      const [s, e] = [cut(before), cut(next)];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const f = (j: 0 | 1): number => s[j] * (1 - t) ** 2 + 2 * p[j] * t * (1 - t) + e[j] * t * t;
        this.add([f(0), f(1)]);
      }
    });
    this.corners = [];
    return this.far[this.far.length - 1]!;
  }

  private add(p: Point): void {
    const q = this.points[this.points.length - 1]!;
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < 1e-6) return;
    this.points.push(p);
    this.far.push(this.far[this.far.length - 1]! + d);
  }
}

/** Gives a way its speeds: from one place to the next, changing evenly from one speed to the other. */
function timed(way: Way, pivot: number, speeds: ReadonlyArray<readonly [to: number, v: number]>, first: number, mark: number, ground: number): Ride {
  const legs: Leg[] = [];
  let [at, from, v0] = [pivot, 0, first];
  let marked = pivot;
  for (const [to, v1] of speeds) {
    if (to - from > 1e-6) {
      if (Math.abs(from - mark) < 1e-6) marked = at;
      const time = (2 * (to - from)) / (v0 + v1);
      legs.push({ at, time, from, v0, v1 });
      at += time;
      from = to;
    }
    v0 = v1;
  }
  return { ticks: Math.ceil(at), points: way.points, far: way.far, legs, pivot, clear: 0, mark: marked, ground, length: from };
}

const { taxi: ROLL, turn: SLOW, creep: CREEP } = PLANES.speeds;

/** From a stand or the hangar to the gate in the air beyond the runway. */
export function departure(stand: number, way: number, pace: number): Ride {
  const p = placeOf(stand);
  const start = way > 0 ? 0 : LAST;
  const w = new Way(p);
  const speeds: Array<[number, number]> = [];
  if (p[0] === start) w.to(start, 0, CORNER).to(start + way * 0.7, 0);
  else {
    // Back along the runway to its start, and round.
    const turn = w.to(p[0], -SIDE, CORNER).to(start + way * SIDE * 2, -SIDE).here();
    speeds.push([0.4, ROLL], [turn - 0.4, ROLL], [turn, SLOW]);
    w.round(start + way * SIDE, -SIDE, -way).to(start + way * SIDE * 2, SIDE, 0.15).to(start + way, 0, 0.3).to(start + way * 1.4, 0);
  }
  const line = w.here();
  const end = w.to(start + way * TAKEOFF_ROLL, 0).here();
  // It lifts after two thirds of the runway.
  const lift = end - TAKEOFF_ROLL + LAST * 0.66;
  return timed(w, stand === HANGAR ? 0 : PLANES.speeds.pivotTicks, [...speeds, [line, SLOW], [end, pace]], CREEP, line, lift);
}
const TAKEOFF_ROLL = LAST + PLANES.approach;

/** From the gate in the air before the runway to a stand or the hangar. */
export function arrival(stand: number, way: number, pace: number): Ride {
  const p = placeOf(stand);
  const start = way > 0 ? 0 : LAST;
  const w = new Way([start - way * PLANES.approach, 0]);
  const touch = w.to(start + way * 0.5, 0).here();
  const room = (p[0] - start) * way;
  let brake: number;
  if (room >= 3) {
    brake = w.to(start + way * Math.min(3.2, room - CORNER), 0).here();
    w.to(p[0], 0, CORNER);
  } else {
    // Too close to stop there: it turns round farther down and rolls back.
    brake = w.to(start + way * 3.2, 0).here();
    w.to(start + way * 3.6, SIDE, 0.15).round(start + way * 3.8, SIDE, way).to(p[0], -SIDE, CORNER);
  }
  const end = w.to(p[0], p[1]).here();
  return timed(w, 0, [[touch, pace], [brake, ROLL], [end - 0.5, ROLL], [end, CREEP]], pace, touch, touch);
}

/** From one place on the ground to another, by way of the runway. */
export function crossing(from: number, to: number): Ride {
  const [p, q] = [placeOf(from), placeOf(to)];
  const w = new Way(p);
  const end = w.to(p[0], -SIDE, CORNER).to(q[0], -SIDE, CORNER).to(q[0], q[1]).here();
  return timed(w, from === HANGAR ? 0 : PLANES.speeds.pivotTicks, [[0.4, ROLL], [end - 0.5, ROLL], [end, CREEP]], CREEP, 0, 0);
}

/** Without this much of the way left the runway is free for others. */
const OFF = 0.65;
function leaving(r: Ride): Ride {
  const last = r.legs[r.legs.length - 1]!;
  return { ...r, clear: Math.floor(last.time + (OFF - 0.5) / ROLL) };
}

const kept = new Map<string, Ride>();
/** The same rides are used again and again. */
export function ride(kind: 'takeoff' | 'landing' | 'cross', from: number, to: number, way: number, pace: number): Ride {
  const key = `${kind}.${from}.${to}.${way}.${pace}`;
  let r = kept.get(key);
  if (!r) {
    r = kind === 'takeoff' ? departure(from, way, pace) : kind === 'landing' ? leaving(arrival(to, way, pace)) : leaving(crossing(from, to));
    kept.set(key, r);
  }
  return r;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Where a plane is `gone` ticks into a ride, which way it points, and how far it has come. */
export function along(r: Ride, gone: number): { a: number; b: number; da: number; db: number; s: number } {
  const last = r.legs[r.legs.length - 1]!;
  // Rides are a part of a tick longer than their legs.
  const t = Math.max(0, Math.min(r.ticks, gone)) * ((last.at + last.time) / r.ticks);
  let s = 0;
  for (const l of r.legs) if (t >= l.at) s = l.from + l.v0 * Math.min(l.time, t - l.at) + ((l.v1 - l.v0) * Math.min(l.time, t - l.at) ** 2) / (2 * l.time);
  const at = (far: number): Point => {
    const f = Math.max(0, Math.min(r.length, far));
    let k = 1;
    while (k < r.far.length - 1 && r.far[k]! < f) k++;
    const u = (f - r.far[k - 1]!) / (r.far[k]! - r.far[k - 1]!);
    const [p, q] = [r.points[k - 1]!, r.points[k]!];
    return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
  };
  const [a, b] = at(s);
  const [x, y] = [at(s - 0.1), at(s + 0.1)];
  const d = Math.hypot(y[0] - x[0], y[1] - x[1]);
  let [da, db] = d > 0 ? [(y[0] - x[0]) / d, (y[1] - x[1]) / d] : [0, 1];
  if (t < r.pivot) {
    // From nose to the terminal round to nose to the runway, over the side it leaves for.
    const turn = smooth(t / r.pivot) * Math.PI;
    const side = (r.points[r.points.length - 1]![0] - r.points[0]![0]) * r.points[0]![1] >= 0 ? 1 : -1;
    [da, db] = [side * Math.sin(turn), Math.cos(turn)];
  }
  return { a, b, da, db, s };
}
