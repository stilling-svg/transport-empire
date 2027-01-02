/** Pixel-art models of the game's buildings, plants and vehicles (all original). */
import * as C from './colors.ts';
import type { RailBridge, RoadBridge } from './kinds.ts';
import { barrel, box, column, ellipsoid, face, gable, pyramid, type BoxMats, type Material, type Ramp, type Solid } from './raster.ts';

/** Repeatable noise in [0, 1) for a pair of whole numbers. */
export function hash(a: number, b: number, s = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;

export const plain = (r: Ramp, l = 0): Material => () => [r, l];
export const speckle = (r: Ramp, s: number, l = 0): Material => (a, b) => [r, l + (hash(Math.floor(a / 2), Math.floor(b), s) > 0.85 ? -0.8 : 0)];
/** Overlapping roof tiles in rows. */
export const roofing = (r: Ramp, s = 0): Material => (a, b) => {
  const row = Math.floor(b / 2.5);
  const edge = mod(b, 2.5) < 0.9;
  return [r, (edge ? -0.9 : 0) + (hash(Math.floor((a + row * 2) / 3), row, s) - 0.5) * 0.9];
};
export const seams = (r: Ramp, w = 4): Material => (a) => [r, mod(a, w) < 1 ? -1 : 0];
export const planks = (r: Ramp): Material => (a, b) => [r, mod(b, 3) < 1 ? -0.9 : (hash(Math.floor(a / 5), Math.floor(b / 3)) - 0.5) * 0.7];
export const bricks = (r: Ramp): Material => (a, b) => {
  const row = Math.floor(b / 2);
  return [r, (hash(Math.floor((a + row * 2) / 4), row) - 0.5) * 1.1];
};

interface Openings {
  /** Window width, spacing, height and storey height. */
  w?: number;
  gap?: number;
  h?: number;
  storey?: number;
  sill?: number;
  /** Wall length, so windows sit evenly and stay off the corners. */
  len: number;
  height: number;
  door?: number;
  doorRamp?: Ramp;
  trim?: Ramp;
  lit?: number;
  seed?: number;
}
/** A wall with rows of framed windows, some of them lit, and perhaps a door. */
export function windows(wall: Material, o: Openings): Material {
  const { w = 3, gap = 4, h = 5, storey = 11, sill = 4, len, height, door, doorRamp = C.WOOD, trim = C.WHITE, lit = 0.15, seed = 0 } = o;
  const n = Math.max(1, Math.floor((len - 3 + gap) / (w + gap)));
  const start = (len - (n * w + (n - 1) * gap)) / 2;
  return (a, b) => {
    if (door !== undefined && b < 8.5 && a > door - 2.6 && a < door + 2.6) {
      if (b > 7.5 || a < door - 1.8 || a > door + 1.8) return [trim, -1];
      return [doorRamp, a > door + 0.7 && b > 3 && b < 4.5 ? 2 : 0];
    }
    const k = Math.floor((a - start) / (w + gap));
    const x = a - start - k * (w + gap);
    const f = Math.floor(b / storey);
    const y = b - f * storey - sill;
    const near = door !== undefined && f === 0 && Math.abs(start + k * (w + gap) + w / 2 - door) < w / 2 + 3;
    if (k >= 0 && k < n && !near && f * storey + sill + h < height) {
      if (x < w && y >= 0 && y < h) {
        if (hash(k, f, seed) < lit) return [C.GLOW, 0.5];
        return [C.GLASS, y > h - 1.5 ? 1.6 : x < 1 ? 1 : 0];
      }
      if (x < w + 0.8 && x > -0.8 && y >= -1 && y < 0) return [trim, 0.6];
    }
    return wall(a, b);
  };
}

export function walls(wall: Material, u: number, v: number, height: number, o: Partial<Openings> = {}): BoxMats {
  const seed = o.seed ?? 0;
  return {
    top: plain(C.PAVING),
    v: windows(wall, { ...o, len: u, height, seed }),
    u: windows(wall, { ...o, door: undefined, len: v, height, seed: seed + 7 }),
  };
}

const WALLS: Ramp[] = [C.CREAM, C.BRICK, C.WHITE, C.BLUEWALL, C.CREAM];
const ROOFS: Ramp[] = [C.ROOF_TILES, C.ROOF_SLATE, C.ROOF_TILES, C.ROOF_SLATE, C.ROOF_COPPER];

/** A small house with a gable roof, chimney, garden hedge and path; `lit` is the share of windows with light. */
export function cottage(s: number, lit = 0.15): Solid[] {
  const wall = WALLS[s % 5]!;
  const roof = ROOFS[(s * 3 + 1) % 5]!;
  const alongU = s % 2 === 0;
  const skin = wall === C.BRICK ? bricks(wall) : speckle(wall, s);
  const [u0, v0, u1, v1] = alongU ? [5, 6, 27, 22] : [7, 5, 23, 26];
  return [
    ...box(u0 - 0.5, v0 - 0.5, 0, u1 + 0.5, v1 + 0.5, 1.5, plain(C.ROCK, -0.5)),
    ...box(u0, v0, 1.5, u1, v1, 13, walls(skin, u1 - u0, v1 - v0, 11.5, { door: alongU ? 6 : 8, sill: 3.5, seed: s, lit, doorRamp: s % 3 ? C.GREEN : C.COMPANY })),
    ...gable(u0, v0, u1, v1, 13, 10, alongU, roofing(roof, s), skin, 2),
    ...(alongU ? box(21, 10, 14, 24, 13, 27, bricks(C.BRICK)) : box(10, 9, 14, 13, 12, 27, bricks(C.BRICK))),
    ...hedge(1, 28.5, 12, 31),
    ...hedge(19, 28.5, 31, 31),
    ellipsoid(28.5, 26, 3, 2.6, 3.4, foliage(s % 2 ? C.FOLIAGE : C.BLOSSOM, s)),
  ];
}

const hedge = (u0: number, v0: number, u1: number, v1: number): Solid[] => box(u0, v0, 0, u1, v1, 3.6, speckle(C.FIR, 3, 0.6));

/** Terraced town house, 2–4 storeys, sometimes with a shop and awning. */
export function townhouse(s: number, floors: number, lit = 0.2): Solid[] {
  const wall = WALLS[(s * 2 + 1) % 5]!;
  const roof = ROOFS[(s + 1) % 5]!;
  const skin = wall === C.BRICK ? bricks(wall) : speckle(wall, s);
  const h = floors * 11 + 1;
  const shop = s % 2 === 0;
  const w = walls(skin, 26, 24, h, { door: shop ? undefined : 13, seed: s, lit, h: 6 });
  const front: Material = (a, b) => {
    if (!shop || b > 10) return w.v(a, b);
    if (b > 8.5) return [C.WHITE, 0];
    if (a > 11 && a < 15) return [C.WOOD, b > 7.5 ? 1 : 0];
    if (b > 2 && mod(a - 1, 12) > 1 && mod(a - 1, 12) < 10) return [C.GLOW, b > 7 ? 0.8 : -0.3];
    return [C.GREEN, 0];
  };
  const out = [
    ...box(3, 4, 0, 29, 28, h, { ...w, v: front }),
    ...box(2.5, 3.5, h - 1, 29.5, 28.5, h + 1.2, plain(C.CREAM, 0.5)),
  ];
  if (s % 3 === 0) {
    out.push(...box(4.5, 5.5, h + 1, 27.5, 26.5, h + 2, seams(C.ROOF_SLATE, 5)));
    out.push(...box(8, 9, h + 2, 14, 15, h + 7, bricks(C.BRICK)));
    out.push(column(21, 13, h + 2, h + 9, 3, 3, planks(C.WOOD)), column(21, 13, h + 9, h + 12, 3.6, 0, plain(C.ROOF_SLATE)));
  } else {
    out.push(...gable(3, 4, 29, 28, h + 1, 9, true, roofing(roof, s), skin, 1));
    out.push(...box(6, 7, h + 2, 10, 10, h + 15, bricks(C.BRICK)), ...box(22, 7, h + 2, 25, 10, h + 14, bricks(C.BRICK)));
    for (const a of [9, 19]) {
      out.push(...box(a, 20, h + 2, a + 5, 26, h + 8, { top: plain(roof), u: plain(wall), v: windows(plain(wall), { len: 5, height: 9, h: 4, sill: 1, w: 3 }) }));
    }
  }
  if (shop) out.push(...box(4, 28, 8, 28, 30.5, 9.5, seamsAwning(s)));
  return out;
}
const seamsAwning = (s: number): Material => (a) => [mod(a, 4) < 2 ? C.WHITE : s % 4 ? C.GREEN : C.COMPANY, 0.6];

export function church(): Solid[] {
  const stone = bricks(C.ROCK);
  const tall: Openings = { len: 22, height: 15, w: 2.4, gap: 4, h: 8, sill: 4, storey: 20, lit: 0.5, trim: C.CREAM };
  return [
    ...box(9, 8, 0, 31, 24, 15, { top: stone, v: windows(stone, tall), u: windows(stone, { ...tall, len: 16, w: 4 }) }),
    ...gable(9, 8, 31, 24, 15, 11, true, roofing(C.ROOF_SLATE, 4), stone, 1.5),
    ...box(1, 10, 0, 12, 22, 32, { top: stone, v: windows(stone, { len: 11, height: 32, w: 3, h: 6, sill: 22, storey: 40, door: 5.5 }), u: stone }),
    ...box(0.3, 9.3, 31, 12.7, 22.7, 33.5, plain(C.ROCK, 1)),
    ...pyramid(1, 10, 12, 22, 33.5, 26, roofing(C.ROOF_COPPER, 2)),
    ...box(6, 15.5, 58, 7, 16.5, 64, plain(C.GOLD, 1)),
  ];
}

/** Jagged peaks filling a mountain tile; `snow` is the share of each peak that is white. */
export function crag(s: number, size: number, snow: number): Solid[] {
  const out: Solid[] = [];
  const peak = (cu: number, cv: number, r: number, rise: number, k: number): void => {
    const du = (hash(s, k, 1) - 0.5) * r * 0.7;
    const dv = (hash(s, k, 2) - 0.5) * r * 0.7;
    const slope = Math.hypot(r, rise);
    const mat: Material = (a, b) => {
      const jag = hash(Math.floor(a / 3), k, s) * 0.16 + hash(Math.floor(a / 1.5), k, s + 1) * 0.08;
      const n = (hash(Math.floor((a + b) / 3), Math.floor(b / 4), s + k) - 0.5) * 1.8;
      return b / slope > 1 - snow + jag ? [C.SNOW, 0.6 + n * 0.25] : [C.ROCK, n - 0.3];
    };
    out.push(...pyramid(cu - r, cv - r, cu + r, cv + r, -2, rise + 2, mat, du, dv));
  };
  peak(16, 16, 17, 27 * size, 0);
  peak(8, 23, 10, 15 * size, 1);
  peak(25, 9, 9, 17 * size, 2);
  peak(24, 25, 9, 11 * size, 3);
  return out;
}

const foliage = (r: Ramp, s: number): Material => (a, b) => [r, (hash(Math.floor(a * 0.9), Math.floor(b * 0.9), s) - 0.5) * 2.2];

export function pine(u: number, v: number, size: number, s: number): Solid[] {
  const m = foliage(C.FIR, s);
  return [
    column(u, v, 0, 4 * size, 1.1, 1, plain(C.WOOD)),
    column(u, v, 3 * size, 12 * size, 5.2 * size, 1.8 * size, m),
    column(u, v, 9 * size, 17 * size, 4.1 * size, 1.2 * size, m),
    column(u, v, 14.5 * size, 23 * size, 2.9 * size, 0, m),
  ];
}
export function tree(u: number, v: number, size: number, s: number): Solid[] {
  const r = s % 7 === 0 ? C.BLOSSOM : C.FOLIAGE;
  const m = foliage(r, s);
  return [
    column(u, v, 0, 8 * size, 1.3, 1, plain(C.WOOD)),
    ellipsoid(u, v, 12 * size, 5.4 * size, 5.6 * size, m),
    ellipsoid(u + 2.6 * size, v - 1, 9.5 * size, 3.8 * size, 3.6 * size, m),
    ellipsoid(u - 2, v + 2.6 * size, 10 * size, 3.8 * size, 3.8 * size, m),
  ];
}

/** Coal mine on 2x2 tiles: winding tower, engine house, conveyor and coal heaps. */
export function coalMine(): Solid[] {
  const out: Solid[] = [];
  const beam = plain(C.WOOD, 0.4);
  // Winding tower: four legs, cross beams and two wheels.
  for (const [u, v] of [[14, 14], [28, 14], [14, 28], [28, 28]] as const) out.push(...box(u, v, 0, u + 2, v + 2, 40, beam));
  for (const z of [12, 25, 38]) {
    out.push(...box(14, 28, z, 30, 30, z + 2, beam), ...box(28, 14, z, 30, 30, z + 2, beam));
    out.push(...box(14, 14, z, 30, 16, z + 2, beam), ...box(14, 14, z, 16, 30, z + 2, beam));
  }
  out.push(...box(13, 13, 40, 31, 31, 42, planks(C.WOOD)));
  const spokes: Material = (x, y) => {
    const d = Math.hypot(x, y);
    if (d > 5.5 || d < 1.6) return [C.COMPANY, 0.6];
    return Math.abs(x) < 0.7 || Math.abs(y) < 0.7 ? [C.COMPANY, 0] : null;
  };
  out.push(barrel(20, 21.5, 22, 48, 7, true, plain(C.COMPANY, 0.6), spokes), barrel(24, 25.5, 22, 48, 7, true, plain(C.COMPANY, 0.6), spokes));
  // Engine house with boiler chimney.
  const brick = bricks(C.BRICK);
  out.push(...box(35, 6, 0, 60, 26, 17, walls(brick, 25, 20, 17, { w: 4, h: 8, storey: 20, sill: 5, gap: 4, lit: 0.6, trim: C.CREAM })));
  out.push(...gable(35, 6, 60, 26, 17, 9, true, roofing(C.ROOF_SLATE), brick, 1.5));
  out.push(column(55, 9, 10, 52, 3.6, 2.6, bandedBrick), column(55, 9, 52, 54, 3.4, 3.4, plain(C.IRON), plain(C.COAL)));
  // Loading shed on stilts over the yard.
  for (const u of [38, 54]) for (const v of [36, 46]) out.push(...box(u, v, 0, u + 2, v + 2, 12, beam));
  out.push(...box(36, 34, 12, 58, 50, 24, { top: planks(C.WOOD), v: planks(C.WOOD), u: planks(C.WOOD) }));
  out.push(...gable(36, 34, 58, 50, 24, 6, true, seams(C.STEEL, 3), planks(C.WOOD), 1.5));
  // Coal heaps.
  const coal: Material = (a, b) => [C.COAL, (hash(Math.floor(a), Math.floor(b), 5) - 0.4) * 3];
  out.push(column(14, 48, 0, 11, 11, 1, coal), column(26, 54, 0, 8, 8, 0.6, coal), column(47, 42, 0, 5, 5, 1, coal));
  return out;
}
const bandedBrick: Material = (a, b) => [b > 36 && b < 39 ? C.CREAM : C.BRICK, (hash(Math.floor(a / 2), Math.floor(b / 2)) - 0.5) * 0.9];

/** Power station on 2x2 tiles: turbine hall, two chimneys and transformer yard. */
export function powerStation(): Solid[] {
  const brick = bricks(C.BRICK);
  const hall: Openings = { len: 50, height: 28, w: 4, gap: 3.5, h: 17, sill: 6, storey: 40, lit: 0.45, trim: C.CREAM };
  const out: Solid[] = [
    ...box(6, 8, 0, 56, 32, 28, { top: seams(C.ROOF_SLATE, 5), v: windows(brick, hall), u: windows(brick, { ...hall, len: 24, seed: 3 }) }),
    ...box(5, 7, 27, 57, 33, 30, plain(C.CREAM, 0.3)),
    ...box(8, 10, 30, 54, 30, 31, seams(C.ROOF_SLATE, 5)),
    ...box(12, 15, 31, 48, 25, 36, { top: seams(C.STEEL, 4), v: windows(plain(C.STEEL), { len: 36, height: 7, w: 3, gap: 2, h: 3, sill: 1, lit: 0.8 }), u: plain(C.STEEL) }),
  ];
  for (const u of [17, 41]) out.push(column(u, 12, 30, 84, 5, 3.4, bandedTall), column(u, 12, 84, 86.5, 4.2, 4.2, plain(C.ROCK, 1), plain(C.COAL)));
  // Coal store and transformers in front.
  out.push(...box(6, 40, 0, 26, 56, 4, plain(C.ROCK)), column(16, 48, 4, 11, 7.5, 1, plain(C.COAL, 0.5)));
  for (const u of [34, 44, 54]) {
    out.push(...box(u, 42, 0, u + 6, 50, 8, seams(C.GREEN, 2)));
    for (const v of [44, 47]) out.push(column(u + 3, v, 8, 13, 0.9, 0.9, (_a, b) => [C.WHITE, mod(b, 2) < 1 ? -1.5 : 0.5]));
  }
  return out;
}
const bandedTall: Material = (a, b) => [b > 44 || (b > 34 && b < 39) ? C.COMPANY : C.CREAM, (hash(Math.floor(a / 2), Math.floor(b / 3)) - 0.5) * 0.7];

/** Farm on 2x2 tiles: red barn, farmhouse, silo and hay. */
export function farm(): Solid[] {
  const red: Material = (a, b) => [C.COMPANY, -0.6 + (mod(a, 3) < 1 ? -0.7 : 0) + (b < 1 ? -1 : 0)];
  const front: Material = (a, b) => {
    const x = Math.abs(a - 11);
    if (x < 6 && b < 12) {
      if (x > 5 || b > 11 || x < 0.6 || Math.abs(b / 11 - (5 - x) / 5) < 0.12) return [C.WHITE, 0.5];
      return [C.COMPANY, -1.4];
    }
    return red(a, b);
  };
  return [
    ...box(4, 6, 0, 36, 28, 15, { top: red, v: red, u: front }),
    ...gable(4, 6, 36, 28, 15, 13, true, seams(C.ROOF_SLATE, 4), red, 2),
    column(45, 14, 0, 32, 6, 6, (a, b) => [C.STEEL, mod(b, 5) < 1 ? -1.2 : mod(a, 7) < 1 ? -0.6 : 0]),
    ellipsoid(45, 14, 32, 6, 6, plain(C.ROOF_COPPER)),
    ...box(40, 38, 0, 58, 52, 11, walls(speckle(C.CREAM, 1), 18, 14, 11, { door: 5, sill: 3 })),
    ...gable(40, 38, 58, 52, 11, 9, true, roofing(C.ROOF_TILES), speckle(C.CREAM, 1), 2),
    ...box(53, 42, 14, 56, 45, 25, brickMat),
    ...[[10, 40], [17, 42], [11, 48], [20, 50]].map(([u, v]) => barrel(u!, u! + 6, v!, 3, 3, true, plain(C.WHEAT), (x, y) => [C.WHEAT, mod(Math.hypot(x, y), 1.6) < 0.8 ? -1 : 0.5])),
    ...tree(56, 58, 1, 14),
  ];
}
const brickMat = bricks(C.BRICK);

/** One platform tile: a strip behind track along u, with a canopy or the station house. */
export function platform(kind: 'plain' | 'canopy' | 'house'): Solid[] {
  const edge: BoxMats = {
    top: (a, b) => [b > 6.4 ? C.GOLD : C.PAVING, (mod(a, 4) < 0.8 || mod(b, 4) < 0.8 ? -0.7 : 0) + 0.2],
    v: bricks(C.BRICK),
    u: bricks(C.BRICK),
  };
  const out = box(0, 0, 0, 32, 7.6, 3.4, edge);
  if (kind === 'canopy') {
    for (const u of [5, 16, 27]) out.push(...box(u, 2.4, 3.4, u + 1, 3.4, 14, plain(C.GREEN, 1)));
    out.push(...gable(0, 0, 32, 6.4, 14, 2.6, true, seams(C.GREEN, 4), plain(C.WHITE), 0));
    out.push(...box(0, 6.2, 12.6, 32, 6.8, 14.2, (a) => [mod(a, 3) < 1.5 ? C.WHITE : C.GREEN, 0.5]));
    out.push(...box(9, 1, 3.4, 14, 2.4, 6, planks(C.WOOD)));
  } else if (kind === 'house') {
    out.push(...box(4, 0.2, 3.4, 28, 5.2, 17, walls(brickMat, 24, 5, 13.6, { door: 12, w: 3, h: 6, sill: 3.6, storey: 20, lit: 0.7, trim: C.CREAM, doorRamp: C.GREEN })));
    out.push(...gable(4, 0.2, 28, 5.2, 17, 5, true, roofing(C.ROOF_SLATE), brickMat, 1));
    out.push(...box(13.4, 0.4, 19, 18.6, 5, 29, { top: plain(C.CREAM), v: (a, b) => (Math.hypot(a - 2.6, b - 6) < 1.8 ? [C.WHITE, 1] : [C.CREAM, 0]), u: plain(C.CREAM) }), ...pyramid(13, 0, 19, 5.4, 29, 7, plain(C.ROOF_COPPER)));
  } else {
    out.push(...box(6, 1, 3.4, 11, 2.4, 6, planks(C.WOOD)), column(24, 2, 3.4, 13, 0.6, 0.5, plain(C.IRON, 1)), ellipsoid(24, 2, 14, 1.4, 1.6, plain(C.GLOW, 1)));
  }
  return out;
}

/**
 * The iron and glass roof of a train hall over one tile of track along u. The
 * side towards the viewer is glass, a see-through picture of its own (`panes`),
 * so the trains can be seen. With `end` the open end at u = 32 (or 0) gets a
 * gable with a clock.
 */
export function hall(end: 0 | 32 | null, panes: boolean): Solid[] {
  const N = 8;
  const at = (k: number): [number, number] => [16 - 16 * Math.cos((k / N) * Math.PI), 14 + 10 * Math.sin((k / N) * Math.PI)];
  const out: Solid[] = [];
  for (let k = 0; k < N; k++) {
    const [[v0, z0], [v1, z1]] = [at(k), at(k + 1)];
    const width = Math.hypot(v1 - v0, z1 - z0);
    const mat: Material = (a, b) => {
      const bar = mod(a, 8) < 1.1 || (k >= 4 && b > width - 0.9);
      if (panes) return k < 4 || bar ? null : [C.GLASS, mod(a + b * 1.5 + k * 5, 16) < 3 ? 3.2 : 1.8];
      if (k < 4) return [C.ROOF_SLATE, mod(a, 4) < 1 ? -0.9 : 0];
      if (bar) return [C.GREEN, -1.2];
      return null;
    };
    out.push(face([[0, v0, z0], [32, v0, z0], [32, v1, z1], [0, v1, z1]], mat, [0, (v0 + v1) / 2 - 16, 8]));
  }
  if (panes && end === null) return out;
  if (!panes) for (const u of [0.2, 15.5]) out.push(...box(u, 30.6, 0, u + 1.1, 31.7, 14, plain(C.GREEN, 1.2)));
  if (!panes) out.push(...box(0, 30.8, 12.6, 32, 31.8, 14.2, plain(C.GREEN, 1.4)));
  if (end !== null) {
    const gableMat: Material = (a, b) => {
      const [x, z] = [a - 16, b];
      const r = Math.hypot(x / 16, z / 10);
      if (r > 1) return null;
      const spoke = mod(Math.atan2(z, x) * 5.1, 2) < 0.45;
      if (panes) return r > 0.88 || b < 1.2 || spoke || Math.hypot(x, z - 4.6) < 3 ? null : [C.GLASS, 2.2];
      if (Math.hypot(x, z - 4.6) < 3) return Math.hypot(x, z - 4.6) > 2.3 ? [C.IRON, 0] : [C.WHITE, 1.4];
      if (r > 0.88 || b < 1.2) return [C.GREEN, 1.2];
      return spoke ? [C.GREEN, 1.2] : null;
    };
    out.push(face([[end, 32, 14], [end, 0, 14], [end, 0, 24.1], [end, 32, 24.1]], gableMat, [end === 0 ? -1 : 1, 0, 0]));
    if (!panes) for (const v of [0.4, 30.4]) out.push(...box(end === 0 ? 0 : 30.6, v, 0, end === 0 ? 1.4 : 32, v + 1.4, 14.4, plain(C.GREEN, 1)));
  }
  return out;
}

export const wheels = (u0: number, u1: number, c: number, half: number, step: number, r = 1.7): Solid[] => {
  const out: Solid[] = [];
  for (let u = u0; u <= u1; u += step) for (const s of [-1, 1]) out.push(barrel(c + s * half - 0.7, c + s * half + 0.7, u, r, r, false, plain(C.IRON), (x, y) => [Math.hypot(x, y) < 0.8 ? C.STEEL : C.IRON, 0]));
  return out;
};

/** Vehicles drive along +u and are centred on (16, 16). */
export function bus(): Solid[] {
  const side: Material = (a, b) => (b > 4 && b < 7.2 ? (mod(a - 1, 3) < 2.2 ? [C.GLASS, b > 6 ? 2 : 0.6] : [C.CREAM, 0.6]) : b > 3.2 && b < 4 ? [C.GOLD, 1] : [C.COMPANY, 0]);
  const front: Material = (a, b) => (b > 3.8 && b < 7.2 && a > 0.7 && a < 5.9 ? [C.GLASS, 1.4] : b < 1.6 && (a < 1.6 || a > 5) ? [C.GLOW, 2] : [C.COMPANY, 0.6]);
  return [...wheels(11, 21, 16, 2.6, 10), ...box(7.5, 12.7, 1.6, 24.5, 19.3, 9.8, { top: (a, b) => [C.CREAM, mod(a, 4) < 0.8 && b > 1.5 && b < 5 ? -1 : 0.5], v: side, u: front })];
}
/** Steam locomotive "Kestrel", about one tile long with its tender. */
export function steamLoco(): Solid[] {
  const g: Material = (a) => [C.GREEN, mod(a, 5) < 0.9 ? 1.8 : 0];
  const cab: Material = (a, b) => (b > 5 && b < 8.5 && a > 1 && a < 5 ? [C.GLASS, 0.5] : [C.GREEN, 0.3]);
  return [
    ...wheels(9, 21, 16, 3.2, 4, 2.1),
    ...box(4, 13, 2.4, 27, 19, 3.8, plain(C.COMPANY, 0.4)),
    barrel(12, 25, 16, 7.8, 3.4, true, g, (x, y) => (Math.hypot(x, y) < 1 ? [C.GOLD, 1] : [C.IRON, 1])),
    column(23, 16, 10, 15, 1.2, 1.7, plain(C.IRON), plain(C.COAL)),
    column(18.6, 16, 10.4, 12.8, 1.5, 1.2, plain(C.GOLD, 0.8)),
    ...box(5.5, 12.4, 3.8, 12, 19.6, 13, { top: plain(C.GREEN), v: cab, u: cab }),
    ...box(4.5, 11.8, 13, 12.8, 20.2, 14.2, plain(C.IRON, 1)),
    ...box(26.8, 12.6, 1.5, 28.2, 19.4, 4, plain(C.COMPANY, 1)),
    ellipsoid(25.4, 16, 12, 1, 1, plain(C.GLOW, 2)),
  ];
}

// ---------------------------------------------------------------------------
// More industries

const logs = (u0: number, u1: number, v: number, z: number, r = 2.2): Solid =>
  barrel(u0, u1, v, z, r, true, (a, b) => [C.WOOD, (hash(Math.floor(a / 3), Math.floor(b)) - 0.6) * 1.2], (x, y) => [C.WOOD, mod(Math.hypot(x, y), 1.4) < 0.6 ? 0.8 : 2]);
function logPile(u: number, v: number, len: number, rows: number): Solid[] {
  const out: Solid[] = [];
  for (let z = 0; z < rows; z++) for (let k = 0; k < rows - z; k++) out.push(logs(u, u + len, v + k * 4.4 + z * 2.2, 2.2 + z * 3.8));
  return out;
}

/** Forestry camp on 2x2 tiles: log cabin, piles of logs, a crane and trees. */
export function lumberCamp(): Solid[] {
  const cabin = planks(C.WOOD);
  return [
    ...box(6, 8, 0, 28, 24, 11, walls(cabin, 22, 16, 11, { door: 6, sill: 3, trim: C.CREAM, doorRamp: C.GREEN })),
    ...gable(6, 8, 28, 24, 11, 9, true, roofing(C.FIR, 2), cabin, 2.5),
    ...box(22, 11, 12, 25, 14, 25, bricks(C.ROCK)),
    ...logPile(6, 40, 20, 4),
    ...logPile(34, 46, 22, 3),
    ...box(36, 32, 0, 38, 34, 28, plain(C.WOOD, 0.4)),
    ...box(24, 32.3, 26, 40, 33.7, 27.6, plain(C.WOOD, 0.8)),
    ...box(25.6, 32.7, 14, 26.2, 33.3, 26, plain(C.IRON)),
    logs(20, 32, 33, 12.4, 2),
    ...pine(46, 10, 1.15, 1), ...pine(56, 18, 1, 2), ...pine(38, 7, 0.9, 3), ...pine(58, 6, 1.1, 4), ...pine(50, 24, 0.85, 5), ...pine(58, 34, 0.95, 6),
    column(12, 32, 0, 3, 2.4, 2.2, plain(C.WOOD), plain(C.WOOD, 1)),
  ];
}

/** Sawmill on 2x2 tiles: long open saw hall, sawdust burner and stacks of planks. */
export function sawmill(): Solid[] {
  const boards = planks(C.WOOD);
  const hall: Material = (a, b) => (b < 12 && mod(a, 12) > 1.6 ? [C.WOOD, b > 10 ? -2.6 : -2] : boards(a, b));
  const stack = (u: number, v: number, h: number): Solid[] => box(u, v, 0.5, u + 13, v + 7, h, (a, b) => [C.WHEAT, mod(b, 2) < 0.7 ? -1.6 : mod(a, 4.3) < 0.6 ? -0.8 : 0.3]);
  return [
    ...box(5, 6, 0, 45, 28, 15, { top: boards, v: hall, u: boards }),
    ...gable(5, 6, 45, 28, 15, 11, true, seams(C.STEEL, 4), boards, 2),
    ...box(16, 14, 22, 30, 20, 31, { top: seams(C.STEEL, 4), v: windows(boards, { len: 14, height: 9, w: 2, gap: 2, h: 3, sill: 3, lit: 0.3 }), u: boards }),
    column(54, 14, 0, 26, 6.5, 3.6, (a, b) => [C.IRON, 1 + (mod(b, 6) < 1 ? -1 : 0) + (hash(Math.floor(a / 2), Math.floor(b)) - 0.5)]),
    ellipsoid(54, 14, 26, 3.8, 3.4, (a) => [C.COMPANY, mod(a, 2) < 1 ? -1 : 0]),
    ...logPile(6, 40, 16, 4),
    ...stack(28, 38, 9), ...stack(28, 48, 6), ...stack(45, 36, 5), ...stack(45, 46, 10),
    column(56, 58, 0, 6, 5, 0.6, plain(C.WHEAT, -0.4)),
  ];
}

/** Food factory on 2x2 tiles: brick works with saw-tooth roof, tank and tall silos. */
export function foodFactory(): Solid[] {
  const wall = bricks(C.CREAM);
  const o: Openings = { len: 40, height: 18, w: 4, gap: 3, h: 9, sill: 5, storey: 30, lit: 0.5 };
  const out: Solid[] = [...box(4, 24, 0, 44, 56, 18, { top: seams(C.ROOF_SLATE, 4), v: windows(wall, { ...o, door: 20, doorRamp: C.COMPANY }), u: windows(wall, { ...o, len: 32, seed: 4 }) })];
  // Saw-tooth roof lights.
  for (const v of [24, 35, 46]) {
    out.push(
      face([[4, v + 10, 18], [44, v + 10, 18], [44, v, 26], [4, v, 26]], seams(C.ROOF_TILES, 4), [0, 1, 1]),
      face([[4, v, 18], [44, v, 18], [44, v, 26], [4, v, 26]], plain(C.GLASS), [0, -1, 0]),
      face([[44, v, 18], [44, v + 10, 18], [44, v, 26]], wall, [1, 0, 0]),
      face([[4, v, 18], [4, v + 10, 18], [4, v, 26]], wall, [-1, 0, 0]),
    );
  }
  const silo: Material = (a, b) => [C.WHITE, (mod(b, 9) < 0.9 ? -0.8 : 0) + (mod(a, 9) < 0.7 ? -0.5 : 0)];
  for (const u of [10, 22, 34]) out.push(column(u, 13, 0, 44, 6, 6, silo), column(u, 13, 44, 49, 6.4, 1, plain(C.COMPANY)));
  out.push(...box(8, 11.5, 48, 36, 14.5, 52, seams(C.STEEL, 3)));
  out.push(column(54, 34, 0, 50, 3.6, 2.6, (a, b) => [b > 42 ? C.COMPANY : C.CREAM, (hash(Math.floor(a / 2), Math.floor(b / 3)) - 0.5) * 0.7]), column(54, 34, 50, 52, 3.2, 3.2, plain(C.IRON), plain(C.COAL)));
  out.push(barrel(47, 60, 14, 7, 5, true, seams(C.STEEL, 5), plain(C.STEEL, 0.5)));
  for (const [u, v] of [[50, 48], [55, 48], [52, 54]] as const) out.push(...box(u, v, 0, u + 4, v + 4, 4, planks(C.WOOD)));
  return out;
}

// ---------------------------------------------------------------------------
// Stops, depots and bridges

/** Bus shelter on the roadside of a road along u; the roadway itself stays free. */
export function busStop(): Solid[] {
  return [
    ...box(6, 1, 0, 26, 7.5, 1.4, plain(C.PAVING, 0.5)),
    ...box(8, 1.6, 1.4, 22, 2.4, 10, (a, b) => (b > 3 && b < 8 && mod(a, 5) > 1 ? [C.GLASS, 1.2] : [C.GREEN, 0.4])),
    ...box(8, 6, 1.4, 8.8, 6.8, 10, plain(C.GREEN)), ...box(21.2, 6, 1.4, 22, 6.8, 10, plain(C.GREEN)),
    ...box(7, 0.8, 10, 23, 7.6, 11.4, plain(C.COMPANY, 0.6)),
    ...box(10, 3, 1.4, 19, 4.6, 4, planks(C.WOOD)),
    ...box(25, 5.6, 0, 25.8, 6.4, 13, plain(C.WHITE)),
    ...box(24, 5.4, 11, 27, 6.6, 15, plain(C.GOLD, 1)),
  ];
}
/** Loading bay: a raised dock with a shed, crates and barrels. */
export function loadingBay(): Solid[] {
  return [
    ...box(3, 0.6, 0, 29, 8, 3, { top: planks(C.WOOD), v: bricks(C.ROCK), u: bricks(C.ROCK) }),
    ...box(4, 1, 3, 15, 5.4, 11, { top: planks(C.WOOD), v: (a, b) => (a > 3 && a < 8 && b < 6 ? [C.WOOD, -1.6] : planks(C.WOOD)(a, b)), u: planks(C.WOOD) }),
    ...box(3, 0.4, 11, 16.4, 8, 12.2, seams(C.STEEL, 3)),
    ...box(18, 2, 3, 22, 6, 7, planks(C.WHEAT)), ...box(19, 2.6, 7, 21.6, 5.2, 9.6, planks(C.WOOD)),
    column(25, 4, 3, 7, 1.7, 1.7, (_a, b) => [C.COMPANY, mod(b, 2) < 0.7 ? -1 : 0]), column(27.6, 5.6, 3, 6.4, 1.4, 1.4, plain(C.GREEN)),
  ];
}
const gate2 = (wall: Material, ramp: Ramp, half: number, tall: number): Material => (a, b) => {
  const x = Math.abs(a - 13);
  if (x < half && b < tall) return b > tall - 1.5 || x > half - 1 ? [C.CREAM, 0] : b > tall * 0.62 ? [ramp, mod(b, 2) < 0.8 ? -1 : 0] : [C.COAL, -1];
  return wall(a, b);
};
/** Garage for road vehicles; the door faces +v. */
export function roadDepot(): Solid[] {
  const wall = bricks(C.BLUEWALL);
  return [
    ...box(3, 4, 0, 29, 28, 14, { top: plain(C.ROOF_SLATE), v: gate2(wall, C.COMPANY, 8, 12), u: windows(wall, { len: 24, height: 14, w: 4, gap: 3, h: 6, sill: 4, storey: 20, lit: 0.4 }) }),
    ...gable(3, 4, 29, 28, 14, 7, false, seams(C.ROOF_SLATE, 4), wall, 1.5),
    ...box(12, 28, 14.5, 20, 28.6, 18, plain(C.GOLD, 0.6)),
    // No gate at the back.
    face([[29, 3.9, 0], [3, 3.9, 0], [3, 3.9, 14], [29, 3.9, 14]], windows(wall, { len: 26, height: 14, w: 4, gap: 5, h: 5, sill: 5, storey: 20, lit: 0.4 }), [0, -1, 0]),
    ...box(24, 7, 16, 27, 10, 25, brickMat),
  ];
}
/** Engine shed for trains; the door faces +v. */
export function trainDepot(): Solid[] {
  return [
    ...box(3, 1, 0, 29, 30, 17, { top: plain(C.ROOF_SLATE), v: gate2(brickMat, C.GREEN, 6.6, 15.5), u: windows(brickMat, { len: 29, height: 17, w: 4, gap: 3, h: 8, sill: 5, storey: 20, lit: 0.4, trim: C.CREAM }) }),
    ...gable(3, 1, 29, 30, 17, 8, false, seams(C.ROOF_SLATE, 4), brickMat, 1.5),
    face([[29, 0.9, 0], [3, 0.9, 0], [3, 0.9, 17], [29, 0.9, 17]], windows(brickMat, { len: 26, height: 17, w: 4, gap: 5, h: 8, sill: 5, storey: 20, lit: 0.4, trim: C.CREAM }), [0, -1, 0]),
    ...box(14, 5, 21, 18, 26, 29, { top: seams(C.ROOF_SLATE, 3), v: plain(C.WOOD, -0.5), u: (a) => [C.WOOD, mod(a, 3) < 1 ? -1.6 : -0.3] }),
  ];
}
/** A see-through steel lattice, `h` high. */
const lattice = (r: Ramp, h: number, bay = 8, l = 0): Material => (a, b) => {
  if (b < 1.1 || b > h - 1.2 || mod(a + 0.5, bay) < 1) return [r, l + (b > h - 1.2 ? 0.8 : 0)];
  const y = (b / h) * bay;
  const zig = mod(Math.floor(a / bay), 2) ? bay - y : y;
  return Math.abs(mod(a, bay) - zig) < 0.9 ? [r, l - 0.4] : null;
};
/** A masonry side with `n` low arches; the dark below them is water in the shade. */
const arches = (wall: Material, ring: Ramp, n: number): Material => (a, b) => {
  const span = 32 / n;
  const x = (mod(a, span) - span / 2) / (span / 2 - 2);
  const top = 4.4 * Math.sqrt(Math.max(0, 1 - x * x));
  return Math.abs(x) < 1 && b < top ? [C.WATER, -2] : Math.abs(x) < 1.12 && b < top + 1.1 ? [ring, 0.5] : wall(a, b);
};
/** Posts with crossed boards between them, over dark water. */
const trestle: Material = (a, b) => {
  const x = mod(a + 1, 8);
  if (b > 4 || x < 2) return [C.WOOD, b > 4 ? 0.4 : 0];
  return Math.abs(x - 2 - b * 1.5) < 0.8 || Math.abs(8 - x - b * 1.5) < 0.8 ? [C.WOOD, -0.6] : [C.WATER, -2];
};
/**
 * A bridge along u: the deck with the railing on its far side or, as the
 * `front`, only the railing on the near side, which goes in front of traffic.
 * Over `land` it is dark below instead of blue.
 */
export function bridge(kind: RoadBridge | RailBridge, rail: boolean, front: boolean, land = false): Solid[] {
  const out: Solid[] = [];
  const deck = (top: Material, wet: Material): void => {
    const dry: Material = (a, b) => {
      const c = wet(a, b);
      return c && c[0] === C.WATER ? [C.COAL, 0.4] : c;
    };
    const side = land ? dry : wet;
    if (!front) out.push(...box(0, 7, -5.5, 32, 25, 0, { top, v: side, u: side }));
  };
  const v = front ? 24.8 : 6.4;
  /** A railing as long as the tile, so bridges of several tiles join up. */
  const railing = (h: number, side: Material, top: Material, thick = 0.9): void => void out.push(...box(0, v, 0, 32, v + thick, h, { top, v: side, u: side }));
  const posts = (at: readonly number[], h: number, m: Material, half = 0.8): void => {
    for (const u of at) out.push(...box(u - half, v - 0.3, 0, u + half, v + 1.2, h, m));
  };
  const ballast = plain(C.BALLAST, -1);
  switch (kind) {
    case 'wood':
      deck(rail ? ballast : plain(C.WOOD, -0.6), trestle);
      if (rail) railing(1.4, plain(C.WOOD, 0.3), plain(C.WOOD, 1));
      else {
        railing(5, (_a, b) => (b > 3.8 || (b > 1.6 && b < 2.6) ? [C.WOOD, 0.9] : null), (a) => [C.WOOD, mod(a, 8) < 1 ? 0 : 1.2]);
        posts([4, 12, 20, 28], 6, plain(C.WOOD, 0.6));
      }
      break;
    case 'stone': {
      const wall = bricks(C.ROCK);
      deck(rail ? ballast : plain(C.PAVING, -0.4), arches(wall, C.PAVING, rail ? 2 : 1));
      railing(rail ? 2.2 : 3.8, wall, plain(C.ROCK, 1.2), 1.4);
      if (!rail) posts([2, 30], 5.4, plain(C.ROCK, 0.9), 1.6);
      break;
    }
    case 'brick':
      deck(plain(C.PAVING, -0.4), arches(brickMat, C.CREAM, 2));
      railing(4, (a, b) => (b > 3 ? [C.CREAM, 0] : brickMat(a, b)), plain(C.CREAM, 0.6), 1.4);
      posts([16], 12, plain(C.IRON, 0.8), 0.5);
      out.push(ellipsoid(16, v + 0.5, 13, 1.7, 1.8, plain(C.GLOW, 1.5)));
      break;
    case 'steel': {
      const [ramp, h] = rail ? [C.STEEL, 11] : [C.GREEN, 9];
      deck(rail ? ballast : plain(C.ASPHALT, -0.2), (a, b) => (b > 3.6 ? [ramp, 0.4] : mod(a - 12, 32) < 8 ? [C.PAVING, -0.4] : [C.WATER, -2]));
      railing(h, lattice(ramp, h, 8, rail ? 0 : 1.3), plain(ramp, rail ? 1.4 : 2.4), 1);
      break;
    }
  }
  return out;
}
/** A piece of a bridge pier, one height step tall, below a deck along u. The top is at 0. */
export function pier(kind: RoadBridge | RailBridge, rail: boolean): Solid[] {
  const block = (m: Material): Solid[] => box(12, 9, -8, 20, 23, 0, m);
  switch (kind) {
    case 'stone':
      return block(bricks(C.ROCK));
    case 'brick':
      return block(brickMat);
    case 'steel':
      return box(11, 9, -8, 21, 23, 0, { top: plain(C.STEEL), v: lattice(rail ? C.STEEL : C.GREEN, 8, 10, rail ? 0 : 1.3), u: lattice(rail ? C.STEEL : C.GREEN, 8, 7, rail ? 0 : 1.3) });
    case 'wood':
      return [6, 25].flatMap((u) => box(u - 1, 8, -8, u + 1, 24, 0, { top: plain(C.WOOD), v: plain(C.WOOD, 0.4), u: lattice(C.WOOD, 8, 8, 0.4) }));
  }
}
/** The legs of a bridge over track or a road, one height step tall: at both ends of the tile, so there is room between them. */
export function legs(kind: RailBridge): Solid[] {
  const pair = (half: number, m: { top: Material; v: Material; u: Material } | Material): Solid[] => [0, 32 - half].flatMap((u) => box(u, 9, 0, u + half, 23, 8, m));
  switch (kind) {
    case 'stone':
      return pair(3, bricks(C.ROCK));
    case 'steel':
      return pair(2.4, { top: plain(C.STEEL), v: plain(C.STEEL, 0.3), u: lattice(C.STEEL, 8, 7, 0) });
    case 'wood':
      return pair(2, { top: plain(C.WOOD), v: plain(C.WOOD, 0.4), u: lattice(C.WOOD, 8, 8, 0.4) });
  }
}
/** A tunnel mouth facing +v, at the back of the tile: a stone (or for trains brick) arch in the hillside. */
export function portal(rail: boolean): Solid[] {
  const [half, rise, h] = rail ? [6.5, 9, 18] : [8.5, 6, 16];
  const stone = rail ? brickMat : bricks(C.ROCK);
  const front: Material = (a, b) => {
    const x = Math.abs(a - 12) / half;
    const top = rise + half * 0.85 * Math.sqrt(Math.max(0, 1 - x * x));
    if (x < 1 && b < top) return [C.COAL, b < 1.5 ? 0 : -2];
    return x < 1.22 && b < rise + half * 0.85 * Math.sqrt(Math.max(0, 1.5 - x * x)) + 0.2 ? [C.PAVING, mod(Math.atan2(b - rise, a - 12) * 6, 2) < 0.4 ? -0.6 : 0.8] : stone(a, b);
  };
  return [
    ...box(4, 0, 0, 28, 5.9, h, { top: plain(C.PAVING, 0.4), v: stone, u: stone }),
    face([[4, 6, 0], [28, 6, 0], [28, 6, h], [4, 6, h]], front, [0, 1, 0]),
    ...box(3, 0, h, 29, 7, h + 1.8, plain(C.PAVING, 0.9)),
    ...box(14.5, 6, h - 2.5, 17.5, 7.4, h + 3.4, plain(rail ? C.CREAM : C.PAVING, 1.2)),
    // Walls that hold the slope on both sides.
    ...box(0, 0, 0, 4, 5, 9, { top: plain(C.PAVING, 0.6), v: stone, u: stone }),
    ...box(28, 0, 0, 32, 5, 9, { top: plain(C.PAVING, 0.6), v: stone, u: stone }),
  ];
}
/** Level crossing posts with the arms up, for track along u. */
export function crossing(): Solid[] {
  const post = (u: number, v: number): Solid[] => [
    ...box(u - 1, v - 1, 0, u + 1, v + 1, 7, plain(C.WHITE)),
    ellipsoid(u, v, 8.4, 1.3, 1.3, plain(C.GLOW, 1)),
  ];
  return [...post(6.6, 6.6), ...post(25.4, 25.4)];
}
/** The arm of one of the two gates; `open` runs from 0 (across the lane) to 1 (upright). */
export function gate(side: 0 | 1, open: number): Solid[] {
  const [u, dir] = side === 0 ? [6.6, 1] : [25.4, -1];
  const angle = (open * Math.PI) / 2.1;
  const out: Solid[] = [];
  for (let k = 0; k < 14; k++) {
    const a = u + dir * Math.cos(angle) * k * 0.8;
    const z = 6.4 + Math.sin(angle) * k * 0.8;
    out.push(...box(a - 0.5, u - 0.6, z - 0.5, a + 0.5, u + 0.6, z + 0.6, plain(k % 5 < 3 ? C.COMPANY : C.WHITE, 1)));
  }
  return out;
}

/** A railway signal on (16, 16) with its arm towards +u: level and red to stop, raised and green to go. */
export function signal(go: number): Solid[] {
  const out: Solid[] = [
    ...box(14.6, 14.6, 0, 17.4, 17.4, 1.5, plain(C.PAVING)),
    ...box(15.3, 15.3, 1, 16.7, 16.7, 19, plain(C.WHITE)),
    ...box(15.3, 15.3, 4, 16.7, 16.7, 7, plain(C.IRON)),
    ellipsoid(16, 16, 20.4, 2.1, 2.1, plain(go < 0.5 ? C.STOP : C.GO, 1.2)),
  ];
  const angle = (go * Math.PI) / 3.6;
  for (let k = 0; k < 9; k++) {
    const a = 17 + Math.cos(angle) * k * 0.9;
    const z = 15.5 + Math.sin(angle) * k * 0.9;
    out.push(...box(a - 0.6, 15.3, z - 1, a + 0.6, 16.7, z + 1, plain(k === 6 ? C.WHITE : C.STOP, 0.4)));
  }
  return out;
}

/** A signal the player places, on (16, 16): a black head with a red lamp above a green one. It looks the same from all sides. */
export function lightSignal(go: boolean): Solid[] {
  const lamp = (z: number, lit: boolean, ramp: Ramp): Solid => ellipsoid(16, 16, z, lit ? 3.6 : 2.7, lit ? 3 : 2, plain(lit ? ramp : C.IRON, lit ? 1.4 : 0));
  return [
    ...box(14.4, 14.4, 0, 17.6, 17.6, 1.6, plain(C.PAVING)),
    ...box(15.2, 15.2, 1, 16.8, 16.8, 12, plain(C.WHITE)),
    ...box(13.8, 13.8, 11, 18.2, 18.2, 24, plain(C.COAL, 0.6)),
    lamp(20.6, !go, C.STOP),
    lamp(14.6, go, C.GO),
  ];
}

// ---------------------------------------------------------------------------
// Life: people, town traffic, cargo being carried and smoke

const COATS: Ramp[] = [C.COMPANY, C.BLUEWALL, C.WHEAT, C.GREEN, C.WOOD, C.CREAM];
/** A tiny person, standing on (16, 16). */
export function person(k: number): Solid[] {
  const coat = COATS[k % COATS.length]!;
  return [
    column(16, 16, 0, 2.4, 0.9, 0.9, plain(C.IRON, 1)),
    column(16, 16, 2.4, 5.6, 1.5, 1, plain(coat, 1)),
    ellipsoid(16, 16, 6.8, 1.1, 1.2, plain(C.SAND, 1)),
    ...(k % 2 ? [column(16, 16, 7.4, 8.4, 1.3, 0.9, plain(k % 3 ? C.IRON : C.WOOD, 1))] : []),
  ];
}
/** A small private car, driving along +u. */
export function townCar(k: number): Solid[] {
  const paint = [C.BLUEWALL, C.CREAM, C.COPPER, C.IRON][k % 4]!;
  const cabin: Material = (a, b) => (b > 0.6 && b < 3 && a > 0.7 ? [C.GLASS, 1.4] : [paint, 0.3]);
  return [
    ...wheels(12.4, 19.6, 16, 2.1, 7.2, 1.4),
    ...box(11, 13.8, 1.4, 21, 18.2, 4.2, { top: plain(paint, 0.7), v: plain(paint), u: (a, b) => (b > 1 && b < 2.4 && (a < 1.2 || a > 3.2) ? [C.GLOW, 2] : [paint, -0.6]) }),
    ...box(11.8, 14, 4.2, 17.2, 18, 7.6, { top: plain(paint, 0.9), v: cabin, u: cabin }),
  ];
}
/** One piece of cargo, standing on (16, 16). */
export function item(kind: 'coal' | 'grain' | 'wood' | 'food' | 'planks' | 'mail'): Solid[] {
  switch (kind) {
    case 'coal':
      return [ellipsoid(16, 16, 1, 2, 1.7, plain(C.COAL, 1))];
    case 'grain':
      return [ellipsoid(16, 16, 1.4, 1.8, 2.2, plain(C.WHEAT, 0.6))];
    case 'wood':
      return [logs(12.5, 19.5, 16, 1.3, 1.3)];
    case 'food':
      return box(14.2, 14.2, 0, 17.8, 17.8, 3.2, planks(C.WHEAT));
    case 'planks':
      return box(12.5, 14.8, 0, 19.5, 17.2, 1.6, plain(C.WHEAT, 0.8));
    case 'mail':
      return [ellipsoid(16, 16, 1.6, 1.9, 2.1, plain(C.CREAM, 0.4))];
  }
}
export const puff = (k: number): Solid[] => [
  ellipsoid(16, 16, 0, 2.6 + k * 1.1, 2.4 + k, plain(C.SMOKE, 0.6)),
  ellipsoid(17.6 + k * 0.5, 15.4, 1 + k * 0.4, 1.8 + k * 0.7, 1.8 + k * 0.6, plain(C.SMOKE, 1)),
];

// ---------------------------------------------------------------------------
// Plants and stones

export function palm(u: number, v: number, size: number, s: number): Solid[] {
  const top = 15 * size;
  const out: Solid[] = [column(u, v, 0, top, 1.3, 0.8, (_a, b) => [C.WOOD, mod(b, 2.4) < 0.8 ? -0.8 : 0.5])];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + s;
    out.push(ellipsoid(u + Math.cos(a) * 4 * size, v + Math.sin(a) * 4 * size, top - 0.5 + (k % 2), 3.4 * size, 1.5 * size, foliage(C.LEAF, s + k)));
  }
  return out;
}
export function jungleTree(u: number, v: number, size: number, s: number): Solid[] {
  const m = foliage(C.PINE, s);
  const l = foliage(C.LEAF, s + 1);
  return [
    column(u, v, 0, 13 * size, 1.7, 1.2, plain(C.WOOD)),
    ellipsoid(u, v, 15 * size, 7 * size, 4.6 * size, m),
    ellipsoid(u + 3, v + 2, 17.5 * size, 4.6 * size, 3.4 * size, l),
    ellipsoid(u - 3, v - 1, 18.5 * size, 4.4 * size, 3.2 * size, l),
  ];
}
export function cactus(u: number, v: number, size: number): Solid[] {
  const m: Material = (a) => [C.LEAF, mod(a, 1.6) < 0.6 ? -1 : 0.3];
  return [
    column(u, v, 0, 12 * size, 1.7, 1.7, m), ellipsoid(u, v, 12 * size, 1.7, 1.7, m),
    barrel(u, u + 4.4, v, 6 * size, 1.1, true, m, m), column(u + 4.4, v, 6 * size - 1, 10 * size, 1.1, 1.1, m), ellipsoid(u + 4.4, v, 10 * size, 1.1, 1.1, m),
    barrel(u - 3.8, u, v, 4.4 * size, 1, true, m, m), column(u - 3.8, v, 4.4 * size - 1, 7.6 * size, 1, 1, m), ellipsoid(u - 3.8, v, 7.6 * size, 1, 1, m),
  ];
}
export const boulder = (u: number, v: number, r: number, s: number): Solid[] => [
  ellipsoid(u, v, 0, r, r * 0.85, (a, b) => [C.ROCK, (hash(Math.floor(a / 1.5), Math.floor(b / 1.5), s) - 0.5) * 1.6]),
  ellipsoid(u + r * 0.8, v + r * 0.6, 0, r * 0.6, r * 0.5, plain(C.ROCK, 0.3)),
];
export const bush = (u: number, v: number, r: number, s: number): Solid[] => [ellipsoid(u, v, r * 0.5, r, r * 0.8, foliage(s % 4 ? C.FOLIAGE : C.BLOSSOM, s))];

// ---------------------------------------------------------------------------
// More vehicles (driving along +u, centred on 16, 16)

export function van(): Solid[] {
  const side: Material = (a, b) => (a > 10 && a < 12.6 && b > 3.4 && b < 6 ? [C.GLASS, 1.2] : b < 1.4 ? [C.IRON, 1] : a > 3 && a < 7 && b > 3 && b < 5 ? [C.GOLD, 1] : [C.COMPANY, 0.4]);
  return [
    ...wheels(11.5, 20.5, 16, 2.6, 9),
    ...box(8.6, 12.9, 1.6, 20, 19.1, 9.6, { top: plain(C.COMPANY, 0.8), v: side, u: (a, b) => (b > 4 && b < 7 && a > 0.7 && a < 5.5 ? [C.GLASS, 1.4] : [C.COMPANY, 0.4]) }),
    ...box(20, 13.4, 1.6, 23.4, 18.6, 5.4, { top: plain(C.COMPANY, 0.6), v: plain(C.COMPANY), u: (a, b) => (b < 2 && (a < 1.4 || a > 3.8) ? [C.GLOW, 2] : [C.IRON, 1]) }),
  ];
}
export function metroCoach(): Solid[] {
  const side: Material = (a, b) => (b > 4 && b < 7.6 ? (mod(a, 4.6) < 0.5 ? [C.WHITE, 0] : [C.GLASS, b > 6.4 ? 1.8 : 0.5]) : b > 2.4 && b < 3.4 ? [C.COMPANY, 0.6] : [C.WHITE, 0.2]);
  return [
    ...wheels(10, 22.4, 16, 2.6, 12.4),
    ...box(6.6, 12.7, 1.4, 25.4, 19.3, 10, { top: (a, b) => [C.WHITE, a > 6 && a < 12 && b > 1.4 && b < 5 ? -1.2 : 0.6], v: side, u: (a, b) => (b > 3 && b < 7.8 && a > 0.5 && a < 6.1 ? [C.GLASS, 1.4] : b < 1.4 && (a < 1.6 || a > 5) ? [C.GLOW, 2] : [C.COMPANY, 0.4]) }),
  ];
}
/** The load on a truck bed or open wagon: a heap, logs, crates or planks. */
export type Load = 'coal' | 'grain' | 'wood' | 'food' | 'planks' | 'ore' | 'steel' | 'none';
export function cargoOn(load: Load, u0: number, u1: number, z: number): Solid[] {
  const heap = (r: Ramp): Solid[] => [ellipsoid((u0 + u1) / 2, 16, z, (u1 - u0) / 2 - 1, 3.4, (a, b) => [r, (hash(Math.floor(a), Math.floor(b), 2) - 0.4) * 2.4])];
  switch (load) {
    case 'coal':
      return heap(C.COAL);
    case 'grain':
      return heap(C.WHEAT);
    case 'wood':
      return [logs(u0 + 0.6, u1 - 0.6, 14.4, z + 0.6, 1.6), logs(u0 + 0.6, u1 - 0.6, 17.6, z + 0.6, 1.6), logs(u0 + 0.6, u1 - 0.6, 16, z + 3, 1.6)];
    case 'food':
      return [...box(u0 + 0.8, 13.4, z, (u0 + u1) / 2 - 0.3, 18.6, z + 3.4, planks(C.WHEAT)), ...box((u0 + u1) / 2 + 0.3, 13.4, z, u1 - 0.8, 18.6, z + 2.6, planks(C.COMPANY))];
    case 'planks':
      return box(u0 + 0.6, 13.4, z, u1 - 0.6, 18.6, z + 3, (_a, b) => [C.WHEAT, mod(b, 1.6) < 0.6 ? -1.5 : 0.6]);
    case 'ore':
      return heap(C.ORE);
    case 'steel':
      // Beams, the middle ones on top of each other.
      return [13.4, 15.2, 17].flatMap((v, n) => box(u0 + 0.6, v, z, u1 - 0.6, v + 1.5, z + (n === 1 ? 3 : 1.6), (_a, b) => [C.STEEL, mod(b, 1.5) < 0.5 ? -1.2 : 1.2]));
    case 'none':
      return [];
  }
}
export function lorry(load: Load): Solid[] {
  const cab: Material = (a, b) => (b > 3.5 && b < 6.5 && a > 0.8 ? [C.GLASS, 1.4] : [C.GREEN, 0.6]);
  return [
    ...wheels(10.5, 21.5, 16, 2.6, 11),
    ...box(7.5, 13, 1.6, 24, 19, 3, plain(C.IRON, 0.5)),
    ...box(18.5, 13, 2.6, 23.2, 19, 10, { top: plain(C.GREEN, 0.4), v: cab, u: cab }),
    ...box(7.5, 12.7, 3, 17.6, 19.3, 6.4, { top: plain(C.WOOD, -1.4), v: planks(C.WOOD), u: planks(C.WOOD) }),
    ...cargoOn(load, 7.8, 17.4, 6.4),
  ];
}
export function openWagon(load: Load): Solid[] {
  const side: Material = (a, b) => [C.WOOD, mod(a, 4) < 0.9 ? -1.6 : mod(b, 2.5) < 0.8 ? -0.7 : 0.4];
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.8, 13, 2, 23.2, 19, 3.2, plain(C.IRON)),
    ...box(9, 12.4, 3.2, 23, 19.6, 7.6, { top: plain(C.WOOD, -1.6), v: side, u: side }),
    ...cargoOn(load, 9.6, 22.4, 7.6),
  ];
}
export function boxcar(body: Ramp, stripe: Ramp): Solid[] {
  const side: Material = (a, b) => (a > 4.6 && a < 9.6 ? [stripe, a < 5.2 || a > 9 || b > 7.6 ? -1 : 0] : [body, mod(a, 2.4) < 0.7 ? -0.9 : 0]);
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.7, 12.4, 2.4, 23.3, 19.6, 11, { top: seams(C.SLATE, 4), v: side, u: (a) => [body, mod(a, 2.4) < 0.7 ? -0.9 : 0] }),
    ...box(8.4, 13.4, 11, 23.6, 18.6, 12.2, seams(C.SLATE, 4)),
  ];
}
/** Diesel locomotive "Falcon". */
export function dieselLoco(): Solid[] {
  const side: Material = (a, b) => (b > 6.4 && b < 9 && mod(a - 2, 5) < 2.6 ? [C.GLASS, 0.8] : b > 3.4 && b < 5 ? [C.GOLD, 0.8] : [C.BLUEWALL, -0.6]);
  return [
    ...wheels(8, 24, 16, 3, 4, 2),
    ...box(5, 12.6, 2.2, 24, 19.4, 12, { top: (a, b) => [C.SLATE, a > 6 && a < 13 && Math.abs(b - 3.4) < 2 ? -1.6 : 0], v: side, u: side }),
    ...box(24, 13, 2.2, 28, 19, 7.6, { top: plain(C.GOLD, 0.6), v: plain(C.GOLD), u: (a, b) => (b > 2 && b < 3.6 && (a < 1.6 || a > 4.4) ? [C.GLOW, 2] : [C.GOLD, 0.6]) }),
    face([[24, 12.9, 7.6], [24, 19.1, 7.6], [23.2, 19.1, 11.6], [23.2, 12.9, 11.6]], plain(C.GLASS, 1), [1, 0, 0.3]),
  ];
}
/** Electric locomotive "Heron" from 1940: a long green box with a bonnet at each end and two pantographs. */
export function heronLoco(): Solid[] {
  const side: Material = (a, b) => (b > 5.6 && b < 8.4 && mod(a - 1.6, 4.4) < 2.6 ? [C.GLASS, 0.9] : b > 3 && b < 4 ? [C.CREAM, 0.6] : [C.GREEN, 0.7]);
  const nose: Material = (a, b) => (b > 2 && b < 3.6 && (a < 1.6 || a > 4.4) ? [C.GLOW, 2] : [C.GREEN, 0.9]);
  const out: Solid[] = [
    ...wheels(7, 25, 16, 4, 4, 2),
    ...box(8, 12.6, 2, 24, 19.4, 11.4, { top: (a, b) => [C.SLATE, Math.abs(b - 3.4) < 1.2 && a % 5 < 3 ? 1 : 0], v: side, u: (a, b) => (b > 5.6 && b < 8.6 && a > 0.8 && a < 6 ? [C.GLASS, 1.4] : [C.GREEN, 0.7]) }),
    ...box(24, 13, 2, 27.6, 19, 6.4, { top: plain(C.GREEN, 1.2), v: plain(C.GREEN, 0.6), u: nose }),
    ...box(4.4, 13, 2, 8, 19, 6.4, { top: plain(C.GREEN, 1.2), v: plain(C.GREEN, 0.6), u: nose }),
  ];
  for (const u of [12, 20]) {
    out.push(face([[u - 2, 15.6, 11.4], [u - 2, 16.4, 11.4], [u, 16.4, 16.4], [u, 15.6, 16.4]], plain(C.IRON, 1), [1, 0, 1]));
    out.push(face([[u + 2, 15.6, 11.4], [u + 2, 16.4, 11.4], [u, 16.4, 16.4], [u, 15.6, 16.4]], plain(C.IRON, 1), [1, 0, 1]));
    out.push(...box(u - 0.5, 13, 16.4, u + 0.5, 19, 17, plain(C.IRON, 1)));
  }
  return out;
}

/** Electric locomotive "Swift" with its pantograph up. */
export function electricLoco(): Solid[] {
  const side: Material = (a, b) => (b > 6 && b < 8.6 && (a < 4 || a > 17) ? [C.GLASS, 1] : b > 3 && b < 4.4 ? [C.WHITE, 0.6] : [C.COMPANY, 0.4]);
  return [
    ...wheels(8, 24, 16, 3, 4, 2),
    ...box(5.4, 12.5, 2, 26, 19.5, 11, { top: seams(C.STEEL, 5), v: side, u: (a, b) => (b > 4.6 && b < 8 && a > 0.6 && a < 6.4 ? [C.GLASS, 1.6] : b < 2 && (a < 1.6 || a > 5.4) ? [C.GLOW, 2] : [C.COMPANY, 0.6]) }),
    ...box(26, 13.2, 2, 27.8, 18.8, 6, plain(C.COMPANY, 1)),
    face([[12, 15.6, 11], [12, 16.4, 11], [16, 16.4, 16], [16, 15.6, 16]], plain(C.IRON, 1), [1, 0, 1]),
    face([[20, 15.6, 11], [20, 16.4, 11], [16, 16.4, 16], [16, 15.6, 16]], plain(C.IRON, 1), [1, 0, 1]),
    ...box(15.4, 12.6, 16, 16.4, 19.4, 16.8, plain(C.IRON, 1)),
  ];
}
export function passengerCar(): Solid[] {
  const side: Material = (a, b) => (b > 3.4 && b < 6.8 ? (mod(a - 1, 3) < 2 ? [C.GLOW, 0.2] : [C.CREAM, 0]) : [C.COMPANY, -0.3]);
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.6, 12.4, 2.4, 23.4, 19.6, 11, { top: seams(C.SLATE, 4), v: side, u: side }),
    ...box(8.6, 13.6, 11, 23.4, 18.4, 12.4, seams(C.SLATE, 4)),
  ];
}
