/** Ground surfaces: terrain texture, roads, track and water, painted per tile. */
import * as C from './colors.ts';
import { hash } from './models.ts';
import { UNIT, box, type Material, type Ramp, type Solid, type Texel } from './raster.ts';

export type Kind = 'grass' | 'rough' | 'field' | 'rock' | 'snow' | 'water' | 'paving' | 'yard' | 'desert';

/** Smooth noise, so colour patches flow across tile borders. */
function smooth(x: number, y: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const f = (t: number) => t * t * (3 - 2 * t);
  const a = f(x - xi);
  const b = f(y - yi);
  const top = hash(xi, yi, s) * (1 - a) + hash(xi + 1, yi, s) * a;
  const low = hash(xi, yi + 1, s) * (1 - a) + hash(xi + 1, yi + 1, s) * a;
  return top * (1 - b) + low * b;
}

function terrain(kind: Kind, u: number, v: number): Texel {
  const fu = Math.floor(u);
  const fv = Math.floor(v);
  const fine = hash(fu >> 1, fv >> 1, 1);
  const patch = smooth(u / 40, v / 40, 2) * 0.65 + smooth(u / 13, v / 13, 3) * 0.35;
  switch (kind) {
    case 'grass': {
      if (hash(fu >> 1, fv >> 1, 8) > 0.9965) return [hash(fu >> 1, fv >> 1, 9) > 0.5 ? C.GOLD : C.WHITE, 0.6];
      return [C.GRASS, -1.6 + patch * 1.7 + (fine > 0.93 ? 0.9 : fine < 0.08 ? -0.9 : 0)];
    }
    case 'rough':
      return [fine > 0.8 ? C.EARTH : C.GRASS, -1.3 + patch + (fine < 0.15 ? -1 : 0)];
    case 'field':
      return [C.WHEAT, -0.7 + ((((v % 4) + 4) % 4) < 1.6 ? -1.1 : 0.2) + (fine > 0.8 ? 0.7 : 0) + patch * 0.5];
    case 'rock':
      return [C.ROCK, -1.4 + patch * 2.2 + (fine > 0.85 ? 0.9 : fine < 0.15 ? -1 : 0)];
    case 'snow':
      return [C.SNOW, -0.6 + patch * 1.2 + (fine < 0.05 ? -1 : 0)];
    case 'desert':
      return [C.EARTH, patch + (fine > 0.95 ? -0.8 : 0)];
    case 'water': {
      const wave = Math.sin((u + v) / 5 + Math.sin((u - v) / 11) * 2.2 + patch * 5);
      return [C.WATER, -1.7 + patch * 0.8 + (wave > 0.93 && hash(fu >> 3, fv >> 3, 4) > 0.45 ? 2 : 0)];
    }
    case 'paving':
      return [C.PAVING, -1.3 + (((u % 5) + 5) % 5 < 0.8 || ((v % 5) + 5) % 5 < 0.8 ? -0.6 : 0) + (fine > 0.9 ? 0.4 : 0)];
    case 'yard':
      return [fine > 0.75 ? C.BALLAST : C.EARTH, -1.6 + patch + (fine < 0.1 ? -1 : 0)];
  }
}

/** Direction bits as in the simulation: 1 = -v, 2 = +u, 4 = +v, 8 = -u. */
const ENDS: Record<number, [number, number]> = { 1: [16, 0], 2: [32, 16], 4: [16, 32], 8: [0, 16] };

/** Distance from the nearest centre line, and how far along it we are. */
function line(bits: number, a: number, b: number): { d: number; s: number } {
  const on = [1, 2, 4, 8].filter((x) => bits & x);
  if (on.length === 2 && bits !== 5 && bits !== 10) {
    // A bend: a quarter circle around the shared corner.
    const cu = bits & 2 ? 32 : 0;
    const cv = bits & 4 ? 32 : 0;
    const r = Math.hypot(a - cu, b - cv);
    return { d: Math.abs(r - 16), s: Math.atan2(Math.abs(b - cv), Math.abs(a - cu)) * 16 };
  }
  let best = { d: 99, s: 0 };
  for (const x of on) {
    const [eu, ev] = ENDS[x]!;
    const du = (eu - 16) / 16;
    const dv = (ev - 16) / 16;
    const t = Math.max(0, Math.min(16, (a - 16) * du + (b - 16) * dv));
    const d = Math.hypot(a - 16 - du * t, b - 16 - dv * t);
    if (d < best.d) best = { d, s: du !== 0 ? a : b };
  }
  return best;
}

export interface GroundTile {
  kind: Kind;
  h: number;
  road?: number;
  rail?: number;
  /** Paved edges along the road. */
  town?: boolean;
}

function surface(t: GroundTile, tu: number, tv: number): Material {
  return (a, b) => {
    if (t.rail) {
      const { d, s } = line(t.rail, a, b);
      const crossing = t.road !== undefined;
      if (d > 3.1 && d < 4.3) return [C.STEEL, 0.6];
      if (crossing && d < 7.5) return [C.WOOD, (((s % 3) + 3) % 3 < 0.9 ? -1 : 0) - 0.3];
      if (!crossing && d < 5.8 && ((s % 4) + 4) % 4 < 1.9) return [C.WOOD, -1.2 - (d > 5 ? 0.6 : 0)];
      if (!crossing && d < 7.4) return [C.BALLAST, -1.3 + (hash(Math.floor(a), Math.floor(b), tu * 31 + tv) - 0.5) * 2];
    }
    if (t.road) {
      const { d, s } = line(t.road, a, b);
      const straight = t.road === 5 || t.road === 10;
      if (d < 7.2) {
        if (straight && d < 0.7 && ((s % 8) + 8) % 8 < 4 && !t.rail) return [C.PAVING, 0.8];
        if (d > 6.2) return [C.ASPHALT, -1.6];
        return [C.ASPHALT, -1 + (hash(Math.floor(a / 2), Math.floor(b / 2), tu * 7 + tv) - 0.5) * 0.7];
      }
      if (t.town) return d < 8.2 ? [C.PAVING, 0.8] : terrain('paving', tu * UNIT + a, tv * UNIT + b);
    }
    return terrain(t.kind, tu * UNIT + a, tv * UNIT + b);
  };
}

const cliff = (kind: Kind): Material => (a, b) => {
  if (kind === 'water') return [C.WATER, -1];
  const top: Ramp = kind === 'snow' ? C.SNOW : kind === 'rock' ? C.ROCK : C.GRASS;
  const soil: Ramp = kind === 'rock' || kind === 'snow' ? C.ROCK : C.EARTH;
  const n = hash(Math.floor(a / 3), Math.floor(b / 2), 6);
  return [soil, (n - 0.5) * 1.8 + (top === C.GRASS && n > 0.9 ? 1 : 0)];
};

/** Height of one terrain step in art pixels. */
export const STEP = 8;

/** One tile of land at (tu, tv), with walls down to `base` steps below zero. */
export function groundTile(t: GroundTile, tu: number, tv: number, base: number): Solid[] {
  const u = tu * UNIT;
  const v = tv * UNIT;
  return box(u, v, base * STEP, u + UNIT, v + UNIT, t.h * STEP, { top: surface(t, tu, tv), v: cliff(t.kind), u: cliff(t.kind) });
}
