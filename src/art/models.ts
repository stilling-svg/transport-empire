/** Pixel-art models of the game's buildings, plants and vehicles (all original). */
import * as C from './colors.ts';
import { barrel, box, column, ellipsoid, gable, pyramid, type BoxMats, type Material, type Ramp, type Solid } from './raster.ts';

/** Repeatable noise in [0, 1) for a pair of whole numbers. */
export function hash(a: number, b: number, s = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;

export const plain = (r: Ramp, l = 0): Material => () => [r, l];
const speckle = (r: Ramp, s: number, l = 0): Material => (a, b) => [r, l + (hash(Math.floor(a / 2), Math.floor(b), s) > 0.85 ? -0.8 : 0)];
/** Overlapping roof tiles in rows. */
const roofing = (r: Ramp, s = 0): Material => (a, b) => {
  const row = Math.floor(b / 2.5);
  const edge = mod(b, 2.5) < 0.9;
  return [r, (edge ? -0.9 : 0) + (hash(Math.floor((a + row * 2) / 3), row, s) - 0.5) * 0.9];
};
const seams = (r: Ramp, w = 4): Material => (a) => [r, mod(a, w) < 1 ? -1 : 0];
const planks = (r: Ramp): Material => (a, b) => [r, mod(b, 3) < 1 ? -0.9 : (hash(Math.floor(a / 5), Math.floor(b / 3)) - 0.5) * 0.7];
const bricks = (r: Ramp): Material => (a, b) => {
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
function windows(wall: Material, o: Openings): Material {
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

function walls(wall: Material, u: number, v: number, height: number, o: Partial<Openings> = {}): BoxMats {
  const seed = o.seed ?? 0;
  return {
    top: plain(C.PAVING),
    v: windows(wall, { ...o, len: u, height, seed }),
    u: windows(wall, { ...o, door: undefined, len: v, height, seed: seed + 7 }),
  };
}

const WALLS: Ramp[] = [C.CREAM, C.BRICK, C.WHITE, C.BLUEWALL, C.CREAM];
const ROOFS: Ramp[] = [C.TILES, C.SLATE, C.TILES, C.SLATE, C.COPPER];

/** A small house with a gable roof, chimney, garden hedge and path. */
export function cottage(s: number): Solid[] {
  const wall = WALLS[s % 5]!;
  const roof = ROOFS[(s * 3 + 1) % 5]!;
  const alongU = s % 2 === 0;
  const skin = wall === C.BRICK ? bricks(wall) : speckle(wall, s);
  const [u0, v0, u1, v1] = alongU ? [5, 6, 27, 22] : [7, 5, 23, 26];
  return [
    ...box(u0 - 0.5, v0 - 0.5, 0, u1 + 0.5, v1 + 0.5, 1.5, plain(C.ROCK, -0.5)),
    ...box(u0, v0, 1.5, u1, v1, 13, walls(skin, u1 - u0, v1 - v0, 11.5, { door: alongU ? 6 : 8, sill: 3.5, seed: s, doorRamp: s % 3 ? C.GREEN : C.COMPANY })),
    ...gable(u0, v0, u1, v1, 13, 10, alongU, roofing(roof, s), skin, 2),
    ...(alongU ? box(21, 10, 14, 24, 13, 27, bricks(C.BRICK)) : box(10, 9, 14, 13, 12, 27, bricks(C.BRICK))),
    ...hedge(1, 28.5, 12, 31),
    ...hedge(19, 28.5, 31, 31),
    ellipsoid(28.5, 26, 3, 2.6, 3.4, foliage(s % 2 ? C.LEAF : C.AUTUMN, s)),
  ];
}

const hedge = (u0: number, v0: number, u1: number, v1: number): Solid[] => box(u0, v0, 0, u1, v1, 3.6, speckle(C.PINE, 3, 0.6));

/** Terraced town house, 2–4 storeys, sometimes with a shop and awning. */
export function townhouse(s: number, floors: number): Solid[] {
  const wall = WALLS[(s * 2 + 1) % 5]!;
  const roof = ROOFS[(s + 1) % 5]!;
  const skin = wall === C.BRICK ? bricks(wall) : speckle(wall, s);
  const h = floors * 11 + 1;
  const shop = s % 2 === 0;
  const w = walls(skin, 26, 24, h, { door: shop ? undefined : 13, seed: s, lit: 0.2, h: 6 });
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
    out.push(...box(4.5, 5.5, h + 1, 27.5, 26.5, h + 2, seams(C.SLATE, 5)));
    out.push(...box(8, 9, h + 2, 14, 15, h + 7, bricks(C.BRICK)));
    out.push(column(21, 13, h + 2, h + 9, 3, 3, planks(C.WOOD)), column(21, 13, h + 9, h + 12, 3.6, 0, plain(C.SLATE)));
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
    ...gable(9, 8, 31, 24, 15, 11, true, roofing(C.SLATE, 4), stone, 1.5),
    ...box(1, 10, 0, 12, 22, 32, { top: stone, v: windows(stone, { len: 11, height: 32, w: 3, h: 6, sill: 22, storey: 40, door: 5.5 }), u: stone }),
    ...box(0.3, 9.3, 31, 12.7, 22.7, 33.5, plain(C.ROCK, 1)),
    ...pyramid(1, 10, 12, 22, 33.5, 26, roofing(C.COPPER, 2)),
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

/** Railway bridge over one water tile: brick piers, deck beams and lattice sides. */
export function railBridge(): Solid[] {
  const lattice: Material = (a, b) => (b < 1.2 || b > 7.8 || mod(a, 8) < 1 || Math.abs(mod(a, 8) - b) < 0.8 || Math.abs(8 - mod(a, 8) - b) < 0.8 ? [C.STEEL, 0] : null);
  const out = [...box(0, 7.5, -1.5, 32, 24.5, 0, plain(C.STEEL, -0.5)), ...box(12, 9, -12, 20, 23, -1.5, bricks(C.BRICK))];
  for (const v of [7, 24.4]) out.push(...box(0, v, 0, 32, v + 0.6, 9, { top: plain(C.STEEL, 1), v: lattice, u: lattice }));
  return out;
}

const foliage = (r: Ramp, s: number): Material => (a, b) => [r, (hash(Math.floor(a * 0.9), Math.floor(b * 0.9), s) - 0.5) * 2.2];

export function pine(u: number, v: number, size: number, s: number): Solid[] {
  const m = foliage(C.PINE, s);
  return [
    column(u, v, 0, 4 * size, 1.1, 1, plain(C.WOOD)),
    column(u, v, 3 * size, 12 * size, 5.2 * size, 1.8 * size, m),
    column(u, v, 9 * size, 17 * size, 4.1 * size, 1.2 * size, m),
    column(u, v, 14.5 * size, 23 * size, 2.9 * size, 0, m),
  ];
}
export function tree(u: number, v: number, size: number, s: number): Solid[] {
  const r = s % 7 === 0 ? C.AUTUMN : C.LEAF;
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
  out.push(...gable(35, 6, 60, 26, 17, 9, true, roofing(C.SLATE), brick, 1.5));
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
    ...box(6, 8, 0, 56, 32, 28, { top: seams(C.SLATE, 5), v: windows(brick, hall), u: windows(brick, { ...hall, len: 24, seed: 3 }) }),
    ...box(5, 7, 27, 57, 33, 30, plain(C.CREAM, 0.3)),
    ...box(8, 10, 30, 54, 30, 31, seams(C.SLATE, 5)),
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
    ...gable(4, 6, 36, 28, 15, 13, true, seams(C.SLATE, 4), red, 2),
    column(45, 14, 0, 32, 6, 6, (a, b) => [C.STEEL, mod(b, 5) < 1 ? -1.2 : mod(a, 7) < 1 ? -0.6 : 0]),
    ellipsoid(45, 14, 32, 6, 6, plain(C.COPPER)),
    ...box(40, 38, 0, 58, 52, 11, walls(speckle(C.CREAM, 1), 18, 14, 11, { door: 5, sill: 3 })),
    ...gable(40, 38, 58, 52, 11, 9, true, roofing(C.TILES), speckle(C.CREAM, 1), 2),
    ...box(53, 42, 14, 56, 45, 25, brickMat),
    ...[[10, 40], [17, 42], [11, 48], [20, 50]].map(([u, v]) => barrel(u!, u! + 6, v!, 3, 3, true, plain(C.WHEAT), (x, y) => [C.WHEAT, mod(Math.hypot(x, y), 1.6) < 0.8 ? -1 : 0.5])),
    ...tree(56, 58, 1, 14),
  ];
}
const brickMat = bricks(C.BRICK);

/** Platform tile beside a track running along u; `hall` adds the station building. */
export function platform(hall: boolean, canopy: boolean): Solid[] {
  const slab: BoxMats = {
    top: (a, b) => [b > 19.5 && b < 21 ? C.GOLD : C.PAVING, (mod(a, 4) < 0.8 || mod(b, 4) < 0.8 ? -0.7 : 0) + 0.2],
    v: bricks(C.BRICK),
    u: bricks(C.BRICK),
  };
  const out = box(0, 0, 0, 32, 22, 4, slab);
  if (hall) {
    out.push(...box(4, 2, 4, 30, 14, 20, walls(brickMat, 26, 12, 16, { door: 13, w: 3, h: 7, sill: 4, storey: 20, lit: 0.6, trim: C.CREAM, doorRamp: C.GREEN })));
    out.push(...gable(4, 2, 30, 14, 20, 8, true, roofing(C.SLATE), brickMat, 2));
    out.push(...box(14, 6, 24, 20, 12, 33, plain(C.CREAM)), ...pyramid(13.5, 5.5, 20.5, 12.5, 33, 7, plain(C.COPPER)));
    out.push(barrel(16, 18, 12, 29, 0.1, true, plain(C.WHITE), plain(C.WHITE)));
  }
  if (canopy) {
    for (const u of [5, 16, 27]) out.push(...box(u, 10, 4, u + 1.2, 11.2, 17, plain(C.GREEN, 1)));
    out.push(...gable(0, 3, 32, 19, 17, 4, true, seams(C.GREEN, 4), plain(C.WHITE), 0));
    out.push(...box(0, 18.5, 15, 32, 19.2, 17, (a) => [mod(a, 3) < 1.5 ? C.WHITE : C.GREEN, 0.5]));
    out.push(...box(8, 5, 4, 14, 7, 6.5, planks(C.WOOD)), ...box(20, 5, 4, 24, 8, 7, planks(C.WOOD)));
  }
  return out;
}

/** Level crossing gate: post with a striped arm across the road (along v). */
export function gate(u: number, v: number, dir: 1 | -1): Solid[] {
  const [a, b] = dir > 0 ? [v, v + 15] : [v - 15, v];
  return [
    ...box(u - 0.8, v - 0.8, 0, u + 0.8, v + 0.8, 9, plain(C.WHITE)),
    ...box(u - 0.5, a, 6, u + 0.5, b, 7.6, (x) => [mod(x, 5) < 2.5 ? C.COMPANY : C.WHITE, 1.4]),
    ellipsoid(u, v, 10, 1.4, 1.4, plain(C.GLOW, 1)),
  ];
}

const wheels = (u0: number, u1: number, c: number, half: number, step: number, r = 1.7): Solid[] => {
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
export function truck(load: Ramp): Solid[] {
  const cab: Material = (a, b) => (b > 3.5 && b < 6.5 && a > 0.8 ? [C.GLASS, 1.4] : [C.GREEN, 0.6]);
  return [
    ...wheels(10.5, 21.5, 16, 2.6, 11),
    ...box(7.5, 13, 1.6, 24, 19, 3, plain(C.IRON, 0.5)),
    ...box(18.5, 13, 2.6, 23.2, 19, 10, { top: plain(C.GREEN, 0.4), v: cab, u: cab }),
    ...box(7.5, 12.7, 3, 17.6, 19.3, 7.4, planks(C.WOOD)),
    ellipsoid(12.5, 16, 6.6, 4, 2.8, (a, b) => [load, (hash(Math.floor(a), Math.floor(b), 2) - 0.4) * 2.4]),
  ];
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
/** Open wagon with a heap of cargo; two wagons per tile. */
export function hopper(load: Ramp): Solid[] {
  const side: Material = (a, b) => [C.WOOD, mod(a, 4) < 0.9 ? -1.6 : mod(b, 2.5) < 0.8 ? -0.7 : 0.4];
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.8, 13, 2, 23.2, 19, 3.2, plain(C.IRON)),
    ...box(9, 12.4, 3.2, 23, 19.6, 8.6, side),
    ellipsoid(16, 16, 7.4, 5.2, 3.6, (a, b) => [load, (hash(Math.floor(a), Math.floor(b), 9) - 0.4) * 2.6]),
  ];
}
export function coach(): Solid[] {
  const side: Material = (a, b) => (b > 3.4 && b < 6.8 ? (mod(a - 1, 3) < 2 ? [C.GLOW, 0.2] : [C.CREAM, 0]) : [C.COMPANY, -0.3]);
  return [
    ...wheels(11, 21, 16, 3, 10, 1.9),
    ...box(8.6, 12.4, 2.4, 23.4, 19.6, 11, { top: seams(C.SLATE, 4), v: side, u: side }),
    ...box(8.6, 13.6, 11, 23.4, 18.4, 12.4, seams(C.SLATE, 4)),
  ];
}
/** A puff of smoke or steam. */
export const puff = (u: number, v: number, z: number, r: number, l = 0): Solid[] => [ellipsoid(u, v, z, r, r * 0.85, plain(C.SMOKE, l))];
