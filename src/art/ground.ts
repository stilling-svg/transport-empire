/** Ground surfaces: terrain texture, roads, track, water and cliff faces. */
import * as C from './colors.ts';
import { PERIOD, WATER_FRAMES, type Kind, type Soil } from './kinds.ts';
import { pileWall, quayWall } from './coast.ts';
import { hash } from './models.ts';
import { UNIT, type Material, type Ramp, type Texel } from './raster.ts';

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Smooth noise with `cells` cells over `size` units, repeating seamlessly. */
function smooth(x: number, y: number, size: number, cells: number, s: number): number {
  const px = (x / size) * cells;
  const py = (y / size) * cells;
  const xi = Math.floor(px);
  const yi = Math.floor(py);
  const f = (t: number) => t * t * (3 - 2 * t);
  const at = (i: number, j: number) => hash(mod(i, cells), mod(j, cells), s);
  const a = f(px - xi);
  const b = f(py - yi);
  return (at(xi, yi) * (1 - a) + at(xi + 1, yi) * a) * (1 - b) + (at(xi, yi + 1) * (1 - a) + at(xi + 1, yi + 1) * a) * b;
}

function terrain(kind: Kind, u: number, v: number, time = 0): Texel {
  const tiles = PERIOD[kind];
  const size = tiles * UNIT;
  const gu = mod(Math.floor(u), size) >> 1;
  const gv = mod(Math.floor(v), size) >> 1;
  const fine = hash(gu, gv, 1);
  const patch = smooth(u, v, size, Math.max(2, Math.round(tiles * 0.8)), 2) * 0.65 + smooth(u, v, size, Math.round(tiles * 2.5), 3) * 0.35;
  switch (kind) {
    case 'grass': {
      if (hash(gu, gv, 8) > 0.9965) return [hash(gu, gv, 9) > 0.5 ? C.GOLD : C.WHITE, 0.6];
      return [C.MEADOW, -1.6 + patch * 1.7 + (fine > 0.93 ? 0.9 : fine < 0.08 ? -0.9 : 0)];
    }
    case 'jungle':
      return [C.GRASS, -2.7 + patch * 1.6 + (fine > 0.9 ? 0.9 : fine < 0.12 ? -0.9 : 0)];
    case 'rough':
      return [hash(gu >> 1, gv >> 1, 5) > 0.55 ? C.HEATHER : C.MEADOW, -1.5 + patch * 1.6 + (fine > 0.92 ? 0.8 : fine < 0.12 ? -0.9 : 0)];
    case 'field':
      return [C.CROP, -0.7 + (mod(v, 4) < 1.6 ? -1.1 : 0.2) + (fine > 0.8 ? 0.7 : 0) + patch * 0.5];
    case 'rock':
      return [C.ROCK, -1.4 + patch * 2.2 + (fine > 0.85 ? 0.9 : fine < 0.15 ? -1 : 0)];
    case 'snow':
      return [C.SNOW, -0.6 + patch * 1.2 + (fine < 0.05 ? -1 : 0)];
    case 'desert': {
      const ripple = Math.sin(((u + v) / size) * Math.PI * 2 * tiles * 1.5 + patch * 9);
      return [C.SAND, -1 + patch * 1.3 + (ripple > 0.86 ? -0.7 : 0) + (fine > 0.97 ? -1 : 0)];
    }
    case 'water': {
      const wave = Math.sin(((u + v) / size) * Math.PI * 2 * tiles + Math.sin(((u - v) / size) * Math.PI * 4) * 2.2 + patch * 5 - time * Math.PI * 2);
      return [C.OPEN_WATER, -1.75 + patch * 0.45 + (wave > 0.95 && hash(gu >> 2, gv >> 2, 4) > 0.62 ? 2 : 0)];
    }
    case 'paving':
      return [C.PAVING, -1.3 + (mod(u, 5.34) < 0.8 || mod(v, 5.34) < 0.8 ? -0.6 : 0) + (fine > 0.9 ? 0.4 : 0)];
    case 'boards':
      return [C.WOOD, 0.2 + (mod(v, 4) < 0.8 ? -1.2 : (hash(Math.floor(u / 16), Math.floor(v / 4), 9) - 0.5) * 0.9)];
    case 'yard':
      return [fine > 0.75 ? C.BALLAST : C.EARTH, -1.6 + patch + (fine < 0.1 ? -1 : 0)];
  }
}

/** Texture of land tile (i, j) within the repeating pattern. */
export const land = (kind: Kind, i: number, j: number): Material => (a, b) => terrain(kind, i * UNIT + a, j * UNIT + b);

/** Water tile (i, j) at one moment of the moving waves. */
export const waves = (i: number, j: number, k: number): Material => (a, b) => terrain('water', i * UNIT + a, j * UNIT + b, k / WATER_FRAMES);

/** Direction bits as in the simulation: 1 = -v, 2 = +u, 4 = +v, 8 = -u. */
const ENDS: Record<number, [number, number]> = { 1: [16, 0], 2: [32, 16], 4: [16, 32], 8: [0, 16] };

/** Distance from the nearest centre line, and how far along it we are. */
function line(bits: number, a: number, b: number, diagonal = false): { d: number; s: number } {
  const on = [1, 2, 4, 8].filter((x) => bits & x);
  if (diagonal) {
    // Straight across the corner; 24 units per tile, so the pattern of the sleepers fits.
    const cu = bits & 2 ? 16 : 0;
    const rising = bits === 3 || bits === 12;
    const [p, q] = [a - cu, rising ? b - (bits & 4 ? 16 : 0) : (bits & 4 ? 32 : 16) - b];
    return { d: Math.abs(p - q) * Math.SQRT1_2, s: (a + (rising ? b : 32 - b)) * 0.75 };
  }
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
    const t = Math.max(0, Math.min(16.5, (a - 16) * du + (b - 16) * dv));
    const d = Math.hypot(a - 16 - du * t, b - 16 - dv * t);
    if (d < best.d) best = { d, s: du !== 0 ? a : b };
  }
  return best;
}

/**
 * All the lines vehicles follow on a tile: normally one, but where something
 * branches off a diagonal line also the ways in and out of the branch.
 */
function lines(bits: number, a: number, b: number, diagonal: number): Array<{ d: number; s: number }> {
  if (!diagonal) return [line(bits, a, b)];
  const out = [line(diagonal, a, b, true)];
  const branch = bits & ~diagonal;
  if (branch) for (const side of [1, 2, 4, 8]) if (diagonal & side) out.push(line(branch | side, a, b));
  return out;
}
/** Tracks that cross: `pairs` are the two sides each line joins (corners are cut straight), `turns` the curves between them. */
const crossed = (pairs: readonly number[], turns: readonly number[], a: number, b: number): Array<{ d: number; s: number }> => [
  ...pairs.map((p) => line(p, a, b, p !== 5 && p !== 10)),
  ...turns.map((t) => line(t, a, b)),
];
const nearest = (all: ReadonlyArray<{ d: number; s: number }>): { d: number; s: number } => all.reduce((p, q) => (q.d < p.d ? q : p));

/** Roadway on top of the land; `town` adds pale kerbs. `diagonal` holds the two sides joined by a diagonal line, if any. */
export const road = (bits: number, town: boolean, diagonal = 0): Material => (a, b) => {
  const all = lines(bits, a, b, diagonal);
  const { d } = nearest(all);
  const straight = diagonal || bits === 5 || bits === 10;
  if (d < 7.2) {
    // The main line keeps its marks where something branches off.
    if (straight && all[0]!.d < (diagonal ? 1.1 : 0.7) && mod(all[0]!.s, 8) < 4) return [C.PAVING, 0.8];
    if (d > 6.2) return [C.ASPHALT, -1.6];
    return [C.ASPHALT, -1 + (hash(Math.floor(a / 2), Math.floor(b / 2), bits) - 0.5) * 0.7];
  }
  return town && d < 8.2 ? [C.PAVING, 0.8] : null;
};

/** Track on ballast, or set in planks where it crosses a road. */
export const rail = (bits: number, crossing: boolean, diagonal = 0): Material =>
  bits === 15 ? railCrossing([5, 10]) : track((a, b) => lines(bits, a, b, diagonal), crossing);

/** Two tracks across each other, with curves where trains turn from one to the other. */
export const railCrossing = (pairs: readonly number[], turns: readonly number[] = []): Material => track((a, b) => crossed(pairs, turns, a, b), false);

const track = (ways: (a: number, b: number) => Array<{ d: number; s: number }>, crossing: boolean): Material => (a, b) => {
  const all = ways(a, b);
  const { d, s } = nearest(all);
  if (all.some((l) => l.d > 3.1 && l.d < 4.3)) return [C.STEEL, 0.6];
  if (crossing) return d < 7.5 ? [C.WOOD, (mod(s, 3) < 0.9 ? -1 : 0) - 0.3] : null;
  if (d < 5.8 && mod(s, 4) < 1.9) return [C.WOOD, -1.2 - (d > 5 ? 0.6 : 0)];
  if (d < 7.4) return [C.BALLAST, -1.3 + (hash(Math.floor(a), Math.floor(b), 5) - 0.5) * 2];
  return null;
};

const SOIL: Record<Soil, Ramp> = { earth: C.EARTH, stone: C.ROCK, sand: C.SAND, sea: C.OPEN_WATER, quay: C.PAVING, piles: C.WOOD };
/** Side of a step in the terrain; row 0 is the grassy top step, the others vary the texture. */
export const cliff = (soil: Soil, row: number): Material => (a, b) =>
  soil === 'quay'
    ? quayWall(a, b + row * 8)
    : soil === 'piles'
    ? pileWall(a, row === 0 ? b : 0)
    : soil === 'sea'
    ? [C.OPEN_WATER, -1]
    : soil === 'earth' && row === 0
      ? [hash(Math.floor(a / 3), Math.floor(b / 2), 6) > 0.86 ? C.EARTH : C.MEADOW, -0.6 + (hash(Math.floor(a), Math.floor(b), 7) - 0.5) * 1.2]
      : soil === 'stone'
        ? [C.ROCK, (hash(Math.floor(a / 2 + Math.sin(b / 3 + row * 5) * 1.5), Math.floor(b / 6) + row * 3, 6) - 0.45) * 2.4]
        : [SOIL[soil], (hash(Math.floor(a / 3), Math.floor(b / 2) + row * 4, 6) - 0.5) * 1.8];

/** Height of one terrain step in art pixels. */
export const STEP = 8;
